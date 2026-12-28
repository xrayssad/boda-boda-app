"""Fares in Tanzanian shillings. Change a price here and it changes everywhere."""
from datetime import timedelta

from django.utils import timezone

from .geo import distance_km
from .models import Driver, RideRequest

COMMISSION = 0.15
SURGE_RADIUS_KM = 6

FARES = {
    'boda':   {'base': 1000, 'per_km': 600,  'per_min': 30, 'minimum': 1500, 'seats': 1},
    'bajaji': {'base': 1500, 'per_km': 800,  'per_min': 40, 'minimum': 2500, 'seats': 3},
    'car':    {'base': 2500, 'per_km': 1200, 'per_min': 60, 'minimum': 4000, 'seats': 4},
    'xl':     {'base': 4000, 'per_km': 1800, 'per_min': 80, 'minimum': 6500, 'seats': 6},
    'parcel': {'base': 1500, 'per_km': 650,  'per_min': 0,  'minimum': 2000, 'seats': 0},
}


def round_100(amount):
    return int(round(amount / 100) * 100)


def fare_for(vehicle_type, km, minutes, surge=1):
    rate = FARES[vehicle_type]
    amount = (rate['base'] + rate['per_km'] * km + rate['per_min'] * minutes) * surge
    return round_100(max(amount, rate['minimum']))


def surge_from(demand, supply):
    """Waiting requests per free driver, stepped so prices do not jitter."""
    if demand < 3:
        return 1.0
    ratio = demand / max(supply, 1)
    if ratio >= 3:
        return 1.6
    if ratio >= 2:
        return 1.4
    if ratio >= 1:
        return 1.2
    return 1.0


def current_surge(lat, lon):
    def near(row):
        return row[0] is not None and distance_km(lat, lon, row[0], row[1]) <= SURGE_RADIUS_KM

    recent = timezone.now() - timedelta(minutes=10)
    waiting = RideRequest.objects.filter(status='pending', scheduled_for=None, created_at__gte=recent)
    free = Driver.objects.filter(is_online=True, is_verified=True).exclude(
        rides__status__in=RideRequest.DRIVER_ACTIVE)
    return surge_from(sum(map(near, waiting.values_list('pickup_lat', 'pickup_lon'))),
                      sum(map(near, free.values_list('lat', 'lon'))))
