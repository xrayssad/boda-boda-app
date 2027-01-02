"""Electricity per trip, and where the vehicle was while it was used.

The readings follow China's GB 17761-2024, 6.7.2 and 6.7.3: pack voltage, current and temperature,
cell voltages, position and speed, at least every 30 s while the vehicle is switched on.

A trip's units come from the best evidence there is, and `energy_source` always says which:
  meter     voltage x current reported by the vehicle's own device, added up over the trip
  battery   battery percent at start and end x battery size (1% of a 3 kWh battery is 0.03 units)
  estimate  km x typical use; nobody measured anything
"""
import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from .geo import distance_km
from .models import Driver, RideRequest, VehicleReading
from .mqtt_service import mqtt_service

# Planning figures until a vehicle has measured trips of its own. Boda: published measurements in
# sub-Saharan Africa run from 30 to 52. The others are our assumptions; replace them with fleet data.
TYPICAL_WH_PER_KM = {'boda': 40, 'bajaji': 70, 'car': 150, 'xl': 200}
MEASURED = ('meter', 'battery')
ON_VEHICLE = ('device', 'demo')  # readings nobody typed

MAX_GAP = timedelta(minutes=2)   # readings further apart than this say nothing about the time between
LIVE = timedelta(minutes=5)
PHONE_EVERY = timedelta(seconds=8)
SWAP_RISE = 10                   # percent; a jump this big mid-trip is a battery swap or a charge
LOW_BATTERY = 20
HOT_BATTERY_C = 80               # the standard's limit when the maker gives none


# ── Collecting ───────────────────────────────────────────

def new_device_key(driver):
    """Only the hash is kept, so the key can be shown once and never read back."""
    key = secrets.token_urlsafe(32)
    Driver.objects.filter(pk=driver.pk).update(device_key_hash=_hash(key))
    return key


def _hash(key):
    return hashlib.sha256(key.encode()).hexdigest()


def driver_for_key(key):
    return Driver.objects.filter(device_key_hash=_hash(key)).first() if key else None


@transaction.atomic
def ingest(driver, readings, source='device'):
    """Store readings, late ones included, and bring the vehicle and any finished trips up to date."""
    rows = [VehicleReading(driver=driver, source=source, **r) for r in readings]
    VehicleReading.objects.bulk_create(rows, ignore_conflicts=True)  # a device may send a batch twice

    # Lock, so an older batch arriving at the same moment cannot overwrite newer values.
    now = Driver.objects.select_for_update().get(pk=driver.pk)
    changes = {}
    placed = max((r for r in rows if r.lat is not None), key=lambda r: r.at, default=None)
    if placed and (not now.located_at or placed.at > now.located_at):
        changes.update(lat=placed.lat, lon=placed.lon, located_at=placed.at)
    charged = max((r for r in rows if r.battery_percent is not None), key=lambda r: r.at, default=None)
    if charged and (not now.battery_at or charged.at > now.battery_at):
        changes.update(battery_percent=charged.battery_percent, battery_at=charged.at)
    warm = max((r for r in rows if r.battery_temp_c is not None), key=lambda r: r.at, default=None)
    if warm and (not now.battery_temp_at or warm.at > now.battery_temp_at):
        changes.update(battery_temp_c=warm.battery_temp_c, battery_temp_at=warm.at)
    if changes:
        Driver.objects.filter(pk=driver.pk).update(**changes)

    first, last = min(r.at for r in rows), max(r.at for r in rows)
    for ride in RideRequest.objects.select_for_update().filter(
            driver=driver, status='completed', started_at__lte=last, completed_at__gte=first):
        settle(ride)
        ride.save(update_fields=SETTLED)
    ride = driver.rides.filter(status__in=RideRequest.DRIVER_ACTIVE).first()
    if ride and 'lat' in changes:
        transaction.on_commit(lambda: mqtt_service.ride_changed(ride, 'moved'))


def note_phone(driver, lat, lon, speed_kmh=None):
    """Keep the phone's position as part of the trip's trail. Called only during a ride."""
    now = timezone.now()
    if not driver.readings.filter(source='phone', at__gt=now - PHONE_EVERY).exists():
        VehicleReading.objects.create(driver=driver, source='phone', at=now, lat=lat, lon=lon, speed_kmh=speed_kmh)


def live_percent(driver):
    """Battery percent from the vehicle itself, if it reported in the last few minutes."""
    return driver.readings.filter(source__in=ON_VEHICLE, battery_percent__isnull=False,
                                  at__gt=timezone.now() - LIVE).order_by('-at').values_list(
        'battery_percent', flat=True).first()


def read_battery(driver, typed=None):
    """Percent now: from the vehicle if it reports, else what the driver typed."""
    percent = live_percent(driver)
    if percent is None and typed is not None:
        percent = typed
        Driver.objects.filter(pk=driver.pk).update(battery_percent=typed, battery_at=timezone.now())
    return percent


def forget_old(driver):
    """Trails are personal data: keep them for TELEMETRY_DAYS only. Trip totals stay."""
    driver.readings.filter(at__lt=timezone.now() - timedelta(days=settings.TELEMETRY_DAYS)).delete()


# ── Working out a trip ───────────────────────────────────

SETTLED = ['driven_km', 'battery_start', 'battery_end', 'energy_kwh', 'energy_source', 'energy_cost']


def trail(ride):
    if not (ride.driver_id and ride.started_at):
        return []
    return list(VehicleReading.objects.filter(
        driver_id=ride.driver_id, at__gte=ride.started_at, at__lte=ride.completed_at or timezone.now()))


def _covers(readings, ride):
    """True when readings run from start to end without a hole."""
    times = [ride.started_at, *(r.at for r in readings), ride.completed_at]
    return len(readings) > 1 and all(b - a <= MAX_GAP for a, b in zip(times, times[1:]))


def _driven_km(readings):
    total, last = 0, None
    for r in readings:
        here = (r.lat, r.lon)
        if last is None:
            last = here
        elif (step := distance_km(*last, *here)) > 0.015:  # less is GPS noise while standing still
            total, last = total + step, here
    return round(total, 2)


def _metered_kwh(readings):
    """Trapezoid sum of volts x amps. Positive amps leave the battery; braking gives some back."""
    return sum((a.voltage * a.current + b.voltage * b.current) / 2 * (b.at - a.at).total_seconds()
               for a, b in zip(readings, readings[1:])) / 3_600_000


def _used_percent(levels):
    used, top = 0, levels[0]
    for before, after in zip(levels, levels[1:]):
        if after - before >= SWAP_RISE:
            used, top = used + top - before, after
    return used + top - levels[-1]


def settle(ride):
    """Fill in the SETTLED fields of a completed ride. Does not save."""
    readings = trail(ride) if ride.completed_at else []
    # The phone and the device are two GPS receivers; mixing them would zigzag.
    for sources in (ON_VEHICLE, ('phone',)):
        placed = [r for r in readings if r.source in sources and r.lat is not None]
        if _covers(placed, ride):
            ride.driven_km = _driven_km(placed)
            break

    size = ride.driver.battery_kwh if ride.driver else None
    if not size:
        return
    kwh = source = None
    own = [r for r in readings if r.source in ON_VEHICLE]
    levels = [r for r in own if r.battery_percent is not None]
    if _covers(levels, ride):
        ride.battery_start, ride.battery_end = levels[0].battery_percent, levels[-1].battery_percent
        kwh, source = _used_percent([r.battery_percent for r in levels]) / 100 * size, 'battery'
    elif ride.battery_start is not None and ride.battery_end is not None:
        kwh, source = (ride.battery_start - ride.battery_end) / 100 * size, 'battery'
    powered = [r for r in own if r.voltage is not None and r.current is not None]
    if _covers(powered, ride):
        kwh, source = _metered_kwh(powered), 'meter'
    if kwh is None or kwh <= 0:  # nothing measured, or a mistyped percent
        kwh = trip_km(ride) * TYPICAL_WH_PER_KM[ride.driver.vehicle_type] / 1000
        source = 'estimate'
    ride.energy_kwh, ride.energy_source = round(kwh, 3), source
    ride.energy_cost = round(kwh * settings.ELECTRICITY_TZS_PER_KWH)


# ── Reading it back ──────────────────────────────────────

def trip_km(ride):
    return ride.driven_km or ride.distance_km


def wh_per_km(kwh, km):
    return round(kwh * 1000 / km) if kwh and km else None


def typical_use(drivers):
    """{driver id: Wh per km}, from the vehicle's own measured trips once they add up to 10 km."""
    sums = RideRequest.objects.filter(
        driver__in=drivers, status='completed', energy_source__in=MEASURED).order_by().values('driver').annotate(
        kwh=Sum('energy_kwh'), km=Sum(Coalesce('driven_km', 'distance_km')))
    own = {s['driver']: wh_per_km(s['kwh'], s['km']) for s in sums if s['km'] >= 10}
    return {d.pk: own.get(d.pk) or TYPICAL_WH_PER_KM[d.vehicle_type] for d in drivers}


def range_km(driver, use):
    if not driver.battery_kwh or driver.battery_percent is None:
        return None
    return round(driver.battery_kwh * driver.battery_percent / 100 * 1000 / use, 1)


def warnings(driver, busy):
    now, found = timezone.now(), []
    if driver.battery_kwh and driver.battery_percent is not None and driver.battery_percent < LOW_BATTERY:
        found.append('low_battery')
    if driver.battery_temp_c is not None and driver.battery_temp_c > HOT_BATTERY_C \
            and driver.battery_temp_at > now - LIVE:
        found.append('hot_battery')
    if busy and (not driver.located_at or driver.located_at < now - MAX_GAP):
        found.append('no_position')
    return found


def energy_data(ride):
    if ride.energy_kwh is None:
        return None
    km = trip_km(ride)
    use = wh_per_km(ride.energy_kwh, km)
    return {'kwh': ride.energy_kwh, 'source': ride.energy_source, 'cost': ride.energy_cost, 'wh_per_km': use,
            'battery_start': ride.battery_start, 'battery_end': ride.battery_end,
            # Short trips are left out: one percent more or less doubles their figure.
            'high': bool(ride.driver and use and km >= 3 and ride.energy_source in MEASURED
                         and use > 1.5 * TYPICAL_WH_PER_KM[ride.driver.vehicle_type])}


def summary(rides):
    """Totals over completed rides of electric vehicles."""
    done = rides.filter(energy_kwh__isnull=False)
    km = Coalesce('driven_km', 'distance_km')
    measured = Q(energy_source__in=MEASURED)
    s = done.aggregate(kwh=Sum('energy_kwh'), cost=Sum('energy_cost'), fares=Sum('estimated_cost'),
                       measured=Sum('energy_kwh', filter=measured), measured_km=Sum(km, filter=measured),
                       trips=Count('id'), km=Sum(km))
    return {'trips': s['trips'] or 0, 'kwh': round(s['kwh'] or 0, 2), 'km': round(s['km'] or 0, 1),
            'cost': s['cost'] or 0, 'fares': int(s['fares'] or 0),
            'wh_per_km': wh_per_km(s['measured'], s['measured_km']),
            'measured_percent': round(100 * (s['measured'] or 0) / s['kwh']) if s['kwh'] else None}
