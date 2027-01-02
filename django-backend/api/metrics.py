"""Fleet figures for Prometheus, read from the database when something may have changed.

Daily figures carry a `date` label for the last 31 days, so a report is exact and
complete even for days when Prometheus was not running.
They name drivers, show their pay and place trips on a map, so the page needs METRICS_TOKEN.

Scrapes come day and night. Answering them from a file while nothing happens lets a serverless
database such as Neon sleep, where every hour awake counts against the free plan.
"""
import uuid
from collections import defaultdict
from datetime import timedelta
from hmac import compare_digest

from django.conf import settings
from django.core.cache import caches
from django.http import HttpResponse, HttpResponseNotFound
from django.utils import timezone
from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Gauge, generate_latest

from . import energy
from .models import Driver, RideRequest, SOSAlert

DAYS = 31
METRICS_MAX_AGE = 60 * 60  # seconds; catches changes made outside the API
MAX_TRIPS = 500  # one series each, so the newest only
OFFLINE, AVAILABLE, ON_RIDE, WAITING_APPROVAL = range(4)
VEHICLE = ['driver', 'plate', 'vehicle_type']

# name: help. Each exists per vehicle and day, and for the whole company per day.
TOTALS = {
    'passenger_trips': 'Completed trips that carried passengers (bookings, not a head count)',
    'parcels': 'Completed parcel deliveries',
    'distance_km': 'Booked route distance of completed trips, without the drive to the pickup',
    'trip_minutes': 'Minutes from PIN start to completion',
    'fares_tzs': 'Fares customers paid',
    'driver_pay_tzs': 'Driver pay after commission, without tips',
    'tips_tzs': 'Tips',
    'energy_kwh': 'Electricity used on completed trips, estimates included',
    'energy_measured_kwh': 'The part of energy_kwh that was measured, not estimated',
    'energy_measured_km': 'Km of the trips whose electricity was measured',
    'energy_cost_tzs': 'Cost of that electricity',
}


def totals_of(ride):
    parcel = ride.vehicle_type == 'parcel'
    timed = ride.started_at and ride.completed_at
    measured = ride.energy_source in energy.MEASURED
    return {
        'passenger_trips': 0 if parcel else 1,
        'parcels': 1 if parcel else 0,
        'distance_km': ride.distance_km,
        'trip_minutes': (ride.completed_at - ride.started_at).total_seconds() / 60 if timed else 0,
        'fares_tzs': float(ride.estimated_cost),
        'driver_pay_tzs': ride.driver_earnings,
        'tips_tzs': ride.tip,
        'energy_kwh': ride.energy_kwh or 0,
        'energy_measured_kwh': ride.energy_kwh or 0 if measured else 0,
        'energy_measured_km': energy.trip_km(ride) if measured else 0,
        'energy_cost_tzs': ride.energy_cost or 0,
    }


def build():
    registry = CollectorRegistry()

    def gauge(name, text, labels=()):
        return Gauge(f'twendego_{name}', text, labels, registry=registry)

    today = timezone.localdate()
    dates = [(today - timedelta(days=n)).isoformat() for n in range(DAYS)]
    since = timezone.now() - timedelta(days=DAYS + 1)
    rides = RideRequest.objects.exclude(customer=None)

    # Now
    drivers = list(Driver.objects.select_related('user'))
    names = {d.pk: (d.user.get_full_name(), d.plate, d.vehicle_type) for d in drivers}
    busy = set(rides.filter(status__in=RideRequest.DRIVER_ACTIVE).values_list('driver_id', flat=True))
    status = gauge('vehicle_status', '0 offline, 1 available, 2 on a ride, 3 waiting for approval', VEHICLE)
    located = gauge('vehicle_located_timestamp_seconds', 'When the vehicle last sent its position', VEHICLE)
    battery = gauge('vehicle_battery_percent', 'Battery level when last reported', VEHICLE)
    for d in drivers:
        status.labels(*names[d.pk]).set(
            WAITING_APPROVAL if not d.is_verified else ON_RIDE if d.pk in busy else AVAILABLE if d.is_online else OFFLINE)
        if d.located_at:
            located.labels(*names[d.pk]).set(d.located_at.timestamp())
        if d.battery_kwh and d.battery_percent is not None:
            battery.labels(*names[d.pk]).set(d.battery_percent)
    live = gauge('rides_live', 'Rides that are not finished', ['status'])
    running = list(rides.filter(status__in=RideRequest.ACTIVE).values_list('status', flat=True))
    for name in RideRequest.ACTIVE:
        live.labels(name).set(running.count(name))
    gauge('sos_open', 'SOS alerts nobody has resolved').set(SOSAlert.objects.filter(resolved=False).count())

    # Per day
    by_vehicle, by_day = defaultdict(lambda: defaultdict(float)), defaultdict(lambda: defaultdict(float))
    ratings = defaultdict(list)
    done = rides.filter(status='completed', completed_at__gte=since).defer('route')
    for ride in done.iterator():
        date = timezone.localdate(ride.completed_at).isoformat()
        for key, value in totals_of(ride).items():
            by_day[date][key] += value
            if ride.driver_id in names:
                by_vehicle[names[ride.driver_id], date][key] += value
        if ride.rating and ride.driver_id in names:
            ratings[names[ride.driver_id]].append(ride.rating)
    for key, text in TOTALS.items():
        vehicle_day = gauge(f'vehicle_day_{key}', text, VEHICLE + ['date'])
        for (vehicle, date), values in by_vehicle.items():
            if date in dates:
                vehicle_day.labels(*vehicle, date).set(values[key])
        day = gauge(f'day_{key}', f'{text}, all vehicles', ['date'])
        for date in dates:
            day.labels(date).set(by_day[date][key])
    trip = gauge('trip_fare_tzs', f'Fare of each completed trip, newest {MAX_TRIPS}, with where it started and ended',
                 VEHICLE + ['date', 'time', 'ride', 'pickup', 'dropoff',
                            'pickup_lat', 'pickup_lon', 'dropoff_lat', 'dropoff_lon'])
    units = gauge('trip_energy_kwh', f'Electricity of each completed trip, newest {MAX_TRIPS}. '
                  'source: meter, battery (percent x size) or estimate',
                  VEHICLE + ['date', 'time', 'ride', 'pickup', 'dropoff', 'source', 'battery_start', 'battery_end'])
    for ride in done.order_by('-completed_at')[:MAX_TRIPS]:
        end = timezone.localtime(ride.completed_at)
        if ride.energy_kwh is not None and ride.driver_id in names and end.date().isoformat() in dates:
            levels = ('' if level is None else f'{level:.0f}' for level in (ride.battery_start, ride.battery_end))
            units.labels(*names[ride.driver_id], end.date().isoformat(), end.strftime('%H:%M'), ride.pk,
                         ride.pickup_location, ride.dropoff_location, ride.energy_source, *levels,
                         ).set(ride.energy_kwh)
        spots = [ride.pickup_lat, ride.pickup_lon, ride.dropoff_lat, ride.dropoff_lon]
        if ride.driver_id in names and end.date().isoformat() in dates and None not in spots:
            trip.labels(*names[ride.driver_id], end.date().isoformat(), end.strftime('%H:%M'), ride.pk,
                        ride.pickup_location, ride.dropoff_location, *(f'{spot:.5f}' for spot in spots),
                        ).set(float(ride.estimated_cost))
    rating = gauge('vehicle_rating', f'Average rating over the last {DAYS} days', VEHICLE)
    for vehicle, stars in ratings.items():
        rating.labels(*vehicle).set(sum(stars) / len(stars))

    asked, cancelled, waits = defaultdict(int), defaultdict(int), defaultdict(list)
    for created, state, arrived, scheduled in rides.filter(created_at__gte=since).values_list(
            'created_at', 'status', 'arrived_at', 'scheduled_for'):
        date = timezone.localdate(created).isoformat()
        asked[date] += 1
        cancelled[date] += state == 'cancelled'
        if arrived and not scheduled:
            waits[date].append((arrived - created).total_seconds() / 60)
    requested = gauge('day_requests', 'Rides requested', ['date'])
    dropped = gauge('day_cancelled', 'Requested rides that were cancelled', ['date'])
    wait = gauge('day_pickup_wait_minutes', 'Average minutes from request to the driver arriving', ['date'])
    for date in dates:
        requested.labels(date).set(asked[date])
        dropped.labels(date).set(cancelled[date])
        if waits[date]:
            wait.labels(date).set(sum(waits[date]) / len(waits[date]))
    return registry


def metrics(request):
    token = settings.METRICS_TOKEN
    given = request.headers.get('Authorization', '')
    if not token:
        return HttpResponseNotFound()
    if not compare_digest(given.encode(), f'Bearer {token}'.encode()):
        # Grafana Cloud sends the token only after it has been asked for one.
        return HttpResponse(status=401, headers={'WWW-Authenticate': 'Bearer'})
    return HttpResponse(_page(), content_type=CONTENT_TYPE_LATEST)


def _page():
    if settings.DEMO_MODE:  # the simulator writes without going through the API
        return generate_latest(build())
    cache = caches['metrics']
    # Read before building: a change during the build makes this page outdated at once.
    key = (cache.get('changed'), timezone.localdate().isoformat())
    kept = cache.get('page')
    if kept and kept[0] == key:
        return kept[1]
    page = generate_latest(build())
    cache.set('page', (key, page), METRICS_MAX_AGE)
    return page


class NoteChanges:
    """Middleware: anything but a read may have changed the figures."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if settings.METRICS_TOKEN and request.method not in ('GET', 'HEAD', 'OPTIONS'):
            caches['metrics'].set('changed', uuid.uuid4().hex, None)
        return response
