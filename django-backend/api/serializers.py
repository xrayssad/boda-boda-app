import math
import re
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.db import transaction
from django.db.models import Avg, Count
from django.utils import timezone
from rest_framework import serializers

from . import energy
from .geo import eta_minutes
from .models import (PAYMENT_CHOICES, VEHICLE_CHOICES, ChatMessage, Driver, Profile, RideRequest, SavedPlace,
                     WalletTransaction)

User = get_user_model()


def clean_phone(value):
    """Store every Tanzanian number as +255XXXXXXXXX."""
    digits = re.sub(r'\D', '', value or '')
    if digits.startswith('255'):
        digits = digits[3:]
    digits = digits.lstrip('0')
    if not re.fullmatch(r'[67]\d{8}', digits):
        raise serializers.ValidationError('Enter a Tanzanian mobile number, like 0712 345 678.')
    return '+255' + digits


class RegisterSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    phone = serializers.CharField(max_length=20)
    email = serializers.EmailField(required=False, allow_blank=True)
    password = serializers.CharField(max_length=128)
    role = serializers.ChoiceField(choices=Profile.ROLES, default='customer')
    vehicle_type = serializers.ChoiceField(choices=VEHICLE_CHOICES[:4], required=False)
    vehicle_model = serializers.CharField(max_length=60, required=False, allow_blank=True)
    plate = serializers.CharField(max_length=15, required=False, allow_blank=True)
    battery_kwh = serializers.FloatField(min_value=0.1, max_value=200, required=False, allow_null=True)

    def validate_phone(self, value):
        phone = clean_phone(value)
        if User.objects.filter(username=phone).exists():
            raise serializers.ValidationError('This number already has an account. Log in instead.')
        return phone

    def validate_email(self, value):
        if value and User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError('This email already has an account. Log in instead.')
        return value.lower()

    def validate_password(self, value):
        validate_password(value)
        return value

    def validate_plate(self, value):
        plate = re.sub(r'\s+', ' ', value.strip().upper())
        if plate and Driver.objects.filter(plate=plate).exists():
            raise serializers.ValidationError('This plate number is already registered.')
        return plate

    def validate(self, data):
        if data['role'] == 'driver' and not all(data.get(k) for k in ('vehicle_type', 'vehicle_model', 'plate')):
            raise serializers.ValidationError('Add your vehicle type, model and plate number.')
        return data

    @transaction.atomic
    def create(self, data):
        first, _, last = data['name'].strip().partition(' ')
        user = User.objects.create_user(username=data['phone'], email=data.get('email', ''),
                                        password=data['password'], first_name=first[:150], last_name=last[:150])
        Profile.objects.create(user=user, role=data['role'], phone=data['phone'])
        if data['role'] == 'driver':
            Driver.objects.create(user=user, vehicle_type=data['vehicle_type'],
                                  vehicle_model=data['vehicle_model'], plate=data['plate'],
                                  battery_kwh=data.get('battery_kwh'))
        return user


def driver_stats(driver):
    stats = driver.rides.filter(status='completed').aggregate(rating=Avg('rating'), trips=Count('id'))
    return {'rating': round(stats['rating'], 1) if stats['rating'] else None, 'trips': stats['trips']}


def user_data(user):
    profile = getattr(user, 'profile', None)
    driver = getattr(user, 'driver', None)
    data = {
        'id': user.id, 'name': user.get_full_name() or user.username, 'email': user.email,
        'phone': profile.phone if profile else '',
        'role': 'admin' if user.is_staff else profile.role if profile else 'customer',
        'emergency_contact': profile.emergency_contact if profile else '',
        'balance': WalletTransaction.balance(user),
    }
    if driver:
        data['driver'] = {'vehicle_type': driver.vehicle_type, 'vehicle_model': driver.vehicle_model,
                          'plate': driver.plate, 'is_verified': driver.is_verified, 'is_online': driver.is_online,
                          'lat': driver.lat, 'lon': driver.lon, 'battery_kwh': driver.battery_kwh,
                          'battery_percent': driver.battery_percent, **driver_stats(driver)}
    return data


class PointSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=255)
    lat = serializers.FloatField(min_value=-12, max_value=0)
    lon = serializers.FloatField(min_value=29, max_value=41)


class EstimateSerializer(serializers.Serializer):
    pickup = PointSerializer()
    dropoff = PointSerializer()


class BookSerializer(serializers.Serializer):
    quote_id = serializers.UUIDField()
    vehicle_type = serializers.ChoiceField(choices=VEHICLE_CHOICES)
    payment_method = serializers.ChoiceField(choices=PAYMENT_CHOICES, default='cash')
    promo_code = serializers.CharField(max_length=20, required=False, allow_blank=True)
    scheduled_for = serializers.DateTimeField(required=False, allow_null=True)
    note = serializers.CharField(max_length=200, required=False, allow_blank=True)
    recipient_name = serializers.CharField(max_length=100, required=False, allow_blank=True)
    recipient_phone = serializers.CharField(max_length=20, required=False, allow_blank=True)

    def validate_recipient_phone(self, value):
        return clean_phone(value) if value else ''


class RateSerializer(serializers.Serializer):
    rating = serializers.IntegerField(min_value=1, max_value=5)
    feedback = serializers.CharField(max_length=300, required=False, allow_blank=True, default='')
    tip = serializers.IntegerField(min_value=0, max_value=100000, default=0)


class LocationSerializer(serializers.Serializer):
    lat = serializers.FloatField(min_value=-12, max_value=0)
    lon = serializers.FloatField(min_value=29, max_value=41)
    heading = serializers.FloatField(default=0)
    speed_kmh = serializers.FloatField(min_value=0, max_value=200, required=False, allow_null=True)


class Measure(serializers.FloatField):
    """An optional sensor value. 'nan' would slip past min and max."""

    def __init__(self, **limits):
        super().__init__(required=False, allow_null=True, **limits)

    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        if not math.isfinite(value):
            self.fail('invalid')
        return value


class BatterySerializer(serializers.Serializer):
    battery_percent = Measure(min_value=0, max_value=100)


class BatterySizeSerializer(serializers.Serializer):
    battery_kwh = serializers.FloatField(min_value=0.1, max_value=200, allow_null=True)


class ReadingSerializer(BatterySerializer):
    at = serializers.DateTimeField()
    lat = Measure(min_value=-12, max_value=0)
    lon = Measure(min_value=29, max_value=41)
    speed_kmh = Measure(min_value=0, max_value=200)
    voltage = Measure(min_value=0, max_value=1000)
    current = Measure(min_value=-1000, max_value=1000)
    battery_temp_c = Measure(min_value=-40, max_value=200)
    cell_min_v = Measure(min_value=0, max_value=10)
    cell_max_v = Measure(min_value=0, max_value=10)

    def validate_at(self, value):
        now = timezone.now()
        if not now - timedelta(days=7) <= value <= now + timedelta(minutes=2):
            raise serializers.ValidationError('Send readings from the last 7 days, with the device clock set right.')
        return value

    def validate(self, data):
        if (data.get('lat') is None) != (data.get('lon') is None):
            raise serializers.ValidationError('Send lat and lon together.')
        return data


class SavedPlaceSerializer(serializers.ModelSerializer):
    class Meta:
        model = SavedPlace
        fields = ['id', 'label', 'name', 'lat', 'lon']


class TransactionSerializer(serializers.ModelSerializer):
    class Meta:
        model = WalletTransaction
        fields = ['id', 'kind', 'amount', 'description', 'ride', 'created_at']


def message_data(message, user):
    return {'id': message.id, 'text': message.text, 'mine': message.sender_id == user.id,
            'created_at': message.created_at}


def _driver_position(ride):
    driver = ride.driver
    if not driver or driver.lat is None or ride.status not in RideRequest.DRIVER_ACTIVE:
        return None
    to_dropoff = ride.status == 'in_progress'
    target = (ride.dropoff_lat, ride.dropoff_lon) if to_dropoff else (ride.pickup_lat, ride.pickup_lon)
    eta = 0 if ride.status == 'arrived' or None in target else eta_minutes(driver.lat, driver.lon, *target)
    return {'lat': driver.lat, 'lon': driver.lon, 'heading': driver.heading, 'eta_min': eta}


def _trip_fields(ride):
    return {
        'id': ride.id, 'status': ride.status, 'vehicle_type': ride.vehicle_type,
        'pickup': {'name': ride.pickup_location, 'lat': ride.pickup_lat, 'lon': ride.pickup_lon},
        'dropoff': {'name': ride.dropoff_location, 'lat': ride.dropoff_lat, 'lon': ride.dropoff_lon},
        'distance_km': ride.distance_km, 'duration_min': ride.duration_min,
        'share_token': str(ride.share_token),
    }


def ride_data(ride, viewer, detail=False):
    """What one person may see of a ride. `viewer` is 'customer', 'driver', 'offer' or 'admin'."""
    data = {
        **_trip_fields(ride),
        'fare': int(ride.estimated_cost), 'surge': ride.surge, 'discount': ride.discount,
        'payment_method': ride.payment_method, 'note': ride.note, 'scheduled_for': ride.scheduled_for,
        'created_at': ride.created_at, 'completed_at': ride.completed_at,
        'cancelled_by': ride.cancelled_by, 'rating': ride.rating, 'tip': ride.tip,
    }
    active = ride.status in RideRequest.DRIVER_ACTIVE
    first_name = (ride.customer_name or 'Customer').split(' ')[0]
    if viewer == 'offer':
        data.pop('share_token')
        data.update(customer={'name': first_name}, away_km=ride.away_km, away_min=ride.away_min,
                    battery_short=ride.battery_short)
        return data
    if detail:
        data['route'] = ride.route
    if viewer in ('driver', 'admin'):
        data['driver_earnings'] = ride.driver_earnings
        data.update(energy=energy.energy_data(ride), driven_km=ride.driven_km)
        data['customer'] = {'name': first_name, 'phone': ride.customer_phone if active else ''}
        if ride.vehicle_type == 'parcel':
            data['recipient'] = {'name': ride.recipient_name, 'phone': ride.recipient_phone if active else ''}
    if viewer == 'driver' and active and ride.driver.battery_kwh:
        data['ask_battery'] = energy.live_percent(ride.driver) is None
    if viewer == 'customer' and ride.status in ('pending', 'accepted', 'arrived'):
        data['pin'] = ride.pin
    if ride.driver:
        data['driver'] = {'name': ride.rider_name, 'phone': ride.rider_phone if active else '',
                          'plate': ride.driver.plate, 'vehicle_model': ride.driver.vehicle_model,
                          'vehicle_type': ride.driver.vehicle_type,
                          **(driver_stats(ride.driver) if detail else {})}
        data['position'] = _driver_position(ride)
    elif ride.rider_name:
        data['driver'] = {'name': ride.rider_name}
    return data


def public_track_data(ride):
    """For anyone holding the share link: no phone numbers, no full names, no fare."""
    data = {**_trip_fields(ride), 'route': ride.route, 'position': _driver_position(ride),
            'customer': (ride.customer_name or 'Customer').split(' ')[0]}
    if ride.driver:
        data['driver'] = {'name': (ride.rider_name or '').split(' ')[0], 'plate': ride.driver.plate,
                          'vehicle_model': ride.driver.vehicle_model}
    return data
