"""Ride rules. Views and the driver simulator both go through here."""
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from . import energy
from .errors import RideError
from .geo import distance_km, eta_minutes
from .models import Driver, PromoCode, Quote, RideRequest, SOSAlert, WalletTransaction
from .mqtt_service import mqtt_service
from .pricing import COMMISSION, round_100

QUOTE_LIFETIME = timedelta(minutes=10)
SCHEDULE_LEAD = timedelta(minutes=15)
COMPATIBLE = {'boda': ['boda', 'parcel'], 'bajaji': ['bajaji'], 'car': ['car'], 'xl': ['xl']}


def announce(ride, event, requests=False):
    """Signal after commit, so a client that refetches sees the new state."""
    def send():
        mqtt_service.ride_changed(ride, event)
        if requests:
            mqtt_service.requests_changed()
    transaction.on_commit(send)


# ── Booking ──────────────────────────────────────────────

def due_now():
    return Q(scheduled_for=None) | Q(scheduled_for__lte=timezone.now() + SCHEDULE_LEAD)


def check_promo(user, code):
    promo = PromoCode.objects.filter(code__iexact=code.strip(), is_active=True).first()
    if not promo or (promo.expires_at and promo.expires_at < timezone.now()):
        raise RideError('This promo code is not valid.')
    past = RideRequest.objects.filter(customer=user).exclude(status='cancelled')
    if promo.first_ride_only and past.exists():
        raise RideError('This promo code is for your first ride only.')
    if past.filter(promo=promo).exists():
        raise RideError('You have already used this promo code.')
    return promo


def discount_for(promo, fare):
    return min(round_100(fare * promo.percent / 100), promo.max_discount, fare) if promo else 0


@transaction.atomic
def book(user, *, quote_id, vehicle_type, payment_method, promo_code='', scheduled_for=None,
         note='', recipient_name='', recipient_phone=''):
    # Lock the customer so a double tap cannot create two rides.
    type(user).objects.select_for_update().get(pk=user.pk)
    quote = Quote.objects.filter(pk=quote_id, created_at__gte=timezone.now() - QUOTE_LIFETIME).first()
    if not quote:
        raise RideError('This price has expired. Check prices again.', 409)
    if vehicle_type not in quote.fares:
        raise RideError('This ride type is not available.')
    if scheduled_for:
        if not timezone.now() + timedelta(minutes=20) <= scheduled_for <= timezone.now() + timedelta(days=30):
            raise RideError('Choose a pickup time between 20 minutes and 30 days from now.')
    elif RideRequest.objects.filter(due_now(), customer=user, status__in=RideRequest.ACTIVE).exists():
        raise RideError('You already have a ride in progress.', 409)
    if vehicle_type == 'parcel' and not (recipient_name and recipient_phone):
        raise RideError('Add the name and phone number of the person receiving the parcel.')

    promo = check_promo(user, promo_code) if promo_code else None
    full_fare = quote.fares[vehicle_type]
    discount = discount_for(promo, full_fare)
    fare = full_fare - discount
    if payment_method == 'wallet' and WalletTransaction.balance(user) < fare:
        raise RideError('Your wallet balance is too low for this ride. Top up or pay another way.')

    ride = RideRequest.objects.create(
        customer=user, customer_name=user.get_full_name(), customer_phone=user.profile.phone,
        pickup_location=quote.pickup['name'], pickup_lat=quote.pickup['lat'], pickup_lon=quote.pickup['lon'],
        dropoff_location=quote.dropoff['name'], dropoff_lat=quote.dropoff['lat'], dropoff_lon=quote.dropoff['lon'],
        route=quote.route, distance_km=quote.distance_km, duration_min=quote.duration_min,
        vehicle_type=vehicle_type, estimated_cost=fare, surge=quote.surge, discount=discount, promo=promo,
        payment_method=payment_method, scheduled_for=scheduled_for, note=note,
        recipient_name=recipient_name, recipient_phone=recipient_phone)
    announce(ride, 'requested', requests=True)
    return ride


# ── Dispatch ─────────────────────────────────────────────

def offers_for(driver):
    """Waiting rides this driver can take, nearest first. DISPATCH_RADIUS_KM = 0 means any distance."""
    radius = settings.DISPATCH_RADIUS_KM
    located = driver.lat is not None
    if not (driver.is_online and driver.is_verified and (located or not radius)):
        return []
    if driver.rides.filter(status__in=RideRequest.DRIVER_ACTIVE).exists():
        return []
    rides = RideRequest.objects.filter(
        due_now(), status='pending', customer__isnull=False,
        vehicle_type__in=COMPATIBLE[driver.vehicle_type]).exclude(declined_by=driver).exclude(customer=driver.user)
    offers = []
    reach = energy.range_km(driver, energy.typical_use([driver])[driver.pk])
    for ride in rides:
        ride.away_km = ride.away_min = None
        if located:
            away = distance_km(driver.lat, driver.lon, ride.pickup_lat, ride.pickup_lon)
            if radius and away > radius:
                continue
            ride.away_km = round(away, 1)
            ride.away_min = eta_minutes(driver.lat, driver.lon, ride.pickup_lat, ride.pickup_lon)
        # A warning, never a filter: the driver may know about a charger or a spare battery.
        ride.battery_short = reach is not None and (ride.away_km or 0) * 1.3 + ride.distance_km > reach
        offers.append(ride)
    return sorted(offers, key=lambda r: r.away_km or 0)


@transaction.atomic
def accept(driver, ride_id):
    driver = Driver.objects.select_for_update().get(pk=driver.pk)
    if not driver.is_verified:
        raise RideError('Your account is waiting for approval.', 403)
    if not driver.is_online:
        raise RideError('Go online to accept rides.')
    if driver.rides.filter(status__in=RideRequest.DRIVER_ACTIVE).exists():
        raise RideError('Finish your current ride first.', 409)
    # One conditional UPDATE decides the winner when several drivers tap together.
    won = RideRequest.objects.filter(
        due_now(), pk=ride_id, status='pending', customer__isnull=False,
        vehicle_type__in=COMPATIBLE[driver.vehicle_type]).exclude(customer=driver.user).update(
        status='accepted', driver=driver, rider_name=driver.user.get_full_name(),
        rider_phone=driver.user.profile.phone, accepted_at=timezone.now(), updated_at=timezone.now())
    if not won:
        raise RideError('This ride was taken by another driver.', 409)
    ride = RideRequest.objects.get(pk=ride_id)
    announce(ride, 'accepted', requests=True)
    return ride


def _driver_ride(driver, ride_id, status):
    ride = RideRequest.objects.select_for_update().filter(pk=ride_id, driver=driver).first()
    if not ride:
        raise RideError('Ride not found.', 404)
    if ride.status != status:
        raise RideError('The ride has already moved on. Refresh to see its status.', 409)
    return ride


@transaction.atomic
def arrive(driver, ride_id):
    ride = _driver_ride(driver, ride_id, 'accepted')
    ride.status, ride.arrived_at = 'arrived', timezone.now()
    ride.save()
    announce(ride, 'arrived')
    return ride


@transaction.atomic
def start(driver, ride_id, pin, battery_percent=None):
    ride = _driver_ride(driver, ride_id, 'arrived')
    if str(pin) != ride.pin:
        raise RideError('Wrong PIN. Ask the customer for the 4-digit PIN in their app.')
    ride.status, ride.started_at = 'in_progress', timezone.now()
    if driver.battery_kwh:
        ride.battery_start = energy.read_battery(driver, battery_percent)
    ride.save()
    announce(ride, 'in_progress')
    return ride


@transaction.atomic
def complete(driver, ride_id, battery_percent=None):
    ride = _driver_ride(driver, ride_id, 'in_progress')
    fare = int(ride.estimated_cost)
    full_fare = fare + ride.discount  # the platform funds promos, not the driver
    ride.driver_earnings = full_fare - round(full_fare * COMMISSION)

    if ride.payment_method == 'wallet':
        type(ride.customer).objects.select_for_update().get(pk=ride.customer_id)
        if WalletTransaction.balance(ride.customer) >= fare:
            WalletTransaction.objects.create(user=ride.customer, ride=ride, kind='ride', amount=-fare,
                                             description=f'{ride.pickup_location} to {ride.dropoff_location}'[:120])
        else:
            ride.payment_method = 'cash'
    if ride.payment_method == 'cash':
        # The driver already holds the fare; settle the difference in the wallet.
        settle = ride.driver_earnings - fare
        kind = 'commission' if settle < 0 else 'earning'
    else:
        settle, kind = ride.driver_earnings, 'earning'
    if settle:
        WalletTransaction.objects.create(user=driver.user, ride=ride, kind=kind, amount=settle,
                                         description=f'Ride #{ride.pk}')
    ride.status, ride.completed_at, ride.is_paid = 'completed', timezone.now(), True
    if driver.battery_kwh:
        ride.battery_end = energy.read_battery(driver, battery_percent)
    energy.settle(ride)
    energy.forget_old(driver)
    ride.save()
    announce(ride, 'completed')
    return ride


@transaction.atomic
def cancel(user, ride_id):
    ride = RideRequest.objects.select_for_update().filter(pk=ride_id).first()
    driver = getattr(user, 'driver', None)
    if ride and ride.customer_id == user.pk:
        if ride.status not in ('pending', 'accepted', 'arrived'):
            raise RideError('This ride can no longer be cancelled.', 409)
        ride.status, ride.cancelled_by = 'cancelled', 'customer'
        ride.save()
    elif ride and driver and ride.driver_id == driver.pk:
        if ride.status not in ('accepted', 'arrived'):
            raise RideError('This ride can no longer be cancelled.', 409)
        # A driver dropping out sends the customer back to the queue, not home.
        ride.declined_by.add(driver)
        ride.status, ride.driver, ride.rider_name, ride.rider_phone = 'pending', None, None, None
        ride.accepted_at = ride.arrived_at = None
        ride.save()
    else:
        raise RideError('Ride not found.', 404)
    announce(ride, ride.status, requests=True)
    return ride


@transaction.atomic
def rate(user, ride_id, rating, feedback='', tip=0):
    ride = RideRequest.objects.select_for_update().filter(pk=ride_id, customer=user).first()
    if not ride:
        raise RideError('Ride not found.', 404)
    if ride.status != 'completed' or ride.rating:
        raise RideError('This ride cannot be rated.', 409)
    if tip and ride.driver:
        type(user).objects.select_for_update().get(pk=user.pk)
        if WalletTransaction.balance(user) < tip:
            raise RideError('Tips are paid from your wallet, and the balance is too low.')
        WalletTransaction.objects.create(user=user, ride=ride, kind='tip', amount=-tip,
                                         description=f'Tip for {ride.rider_name}')
        WalletTransaction.objects.create(user=ride.driver.user, ride=ride, kind='tip', amount=tip,
                                         description=f'Tip from ride #{ride.pk}')
        ride.tip = tip
    ride.rating, ride.feedback = rating, feedback
    ride.save()
    announce(ride, 'rated')
    return ride


def move_driver(driver, lat, lon, heading=0, speed_kmh=None):
    Driver.objects.filter(pk=driver.pk).update(lat=lat, lon=lon, heading=heading, located_at=timezone.now())
    ride = driver.rides.filter(status__in=RideRequest.DRIVER_ACTIVE).first()
    if ride:
        energy.note_phone(driver, lat, lon, speed_kmh)
        mqtt_service.ride_changed(ride, 'moved')


def raise_sos(user, ride, lat=None, lon=None):
    if lat is None and ride.driver:
        lat, lon = ride.driver.lat, ride.driver.lon
    alert, _ = SOSAlert.objects.get_or_create(ride=ride, raised_by=user, resolved=False,
                                              defaults={'lat': lat, 'lon': lon})
    return alert
