import secrets
import uuid

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Sum

VEHICLE_CHOICES = [
    ('boda', 'Boda'),
    ('bajaji', 'Bajaji'),
    ('car', 'Car'),
    ('xl', 'XL'),
    ('parcel', 'Parcel'),
]
PAYMENT_CHOICES = [
    ('cash', 'Cash'),
    ('wallet', 'TwendeGo wallet'),
    ('mpesa', 'M-Pesa'),
    ('mixx', 'Mixx by Yas'),
    ('airtel', 'Airtel Money'),
]


def new_pin():
    return f'{secrets.randbelow(10000):04d}'


class Profile(models.Model):
    ROLES = [('customer', 'Customer'), ('driver', 'Driver')]
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='profile')
    role = models.CharField(max_length=10, choices=ROLES, default='customer')
    phone = models.CharField(max_length=20, unique=True)
    emergency_contact = models.CharField(max_length=20, blank=True, default='')

    def __str__(self):
        return f'{self.user.get_full_name()} ({self.role})'


class Driver(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='driver')
    vehicle_type = models.CharField(max_length=10, choices=VEHICLE_CHOICES[:4], default='boda')
    vehicle_model = models.CharField(max_length=60)
    plate = models.CharField(max_length=15, unique=True)
    is_verified = models.BooleanField(default=False)
    is_online = models.BooleanField(default=False)
    is_bot = models.BooleanField(default=False, help_text='Driven by the simulate_drivers command')
    lat = models.FloatField(null=True, blank=True)
    lon = models.FloatField(null=True, blank=True)
    heading = models.FloatField(default=0)
    located_at = models.DateTimeField(null=True, blank=True)

    # Electric vehicles. No battery size means it runs on fuel.
    battery_kwh = models.FloatField(null=True, blank=True, validators=[MinValueValidator(0.1)])
    battery_percent = models.FloatField(null=True, blank=True)
    battery_at = models.DateTimeField(null=True, blank=True)
    battery_temp_c = models.FloatField(null=True, blank=True)
    battery_temp_at = models.DateTimeField(null=True, blank=True)
    device_key_hash = models.CharField(max_length=64, blank=True, default='', db_index=True, editable=False)

    def __str__(self):
        return f'{self.user.get_full_name()} {self.plate}'


class VehicleReading(models.Model):
    """One moment of a vehicle: where it was and the state of its battery. See energy.py."""
    SOURCES = [('device', 'Device on the vehicle'), ('phone', "Driver's phone"), ('demo', 'Simulator')]
    driver = models.ForeignKey(Driver, on_delete=models.CASCADE, related_name='readings')
    source = models.CharField(max_length=6, choices=SOURCES)
    at = models.DateTimeField()
    lat = models.FloatField(null=True, blank=True)
    lon = models.FloatField(null=True, blank=True)
    speed_kmh = models.FloatField(null=True, blank=True)
    battery_percent = models.FloatField(null=True, blank=True)
    voltage = models.FloatField(null=True, blank=True, help_text='Whole battery, volts')
    current = models.FloatField(null=True, blank=True, help_text='Amps; positive leaves the battery')
    battery_temp_c = models.FloatField(null=True, blank=True)
    cell_min_v = models.FloatField(null=True, blank=True)
    cell_max_v = models.FloatField(null=True, blank=True)

    class Meta:
        ordering = ['at']
        # Also the index every trail lookup uses.
        constraints = [models.UniqueConstraint(fields=['driver', 'at', 'source'], name='one_reading_per_moment')]


class Quote(models.Model):
    """A price promise. The client books against it, so it can never send its own fare."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    pickup = models.JSONField()
    dropoff = models.JSONField()
    distance_km = models.FloatField()
    duration_min = models.PositiveIntegerField()
    route = models.JSONField(default=list)
    surge = models.FloatField(default=1)
    fares = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)


class PromoCode(models.Model):
    code = models.CharField(max_length=20, unique=True)
    percent = models.PositiveIntegerField(validators=[MaxValueValidator(100)])
    max_discount = models.PositiveIntegerField(default=3000)
    first_ride_only = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    expires_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return self.code


class RideRequest(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('accepted', 'Accepted'),
        ('arrived', 'Driver arrived'),
        ('in_progress', 'In progress'),
        ('completed', 'Completed'),
        ('cancelled', 'Cancelled'),
    ]
    DRIVER_ACTIVE = ('accepted', 'arrived', 'in_progress')
    ACTIVE = ('pending',) + DRIVER_ACTIVE

    # People. The name/phone text fields predate accounts and are kept for old rows.
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True,
                                 on_delete=models.SET_NULL, related_name='rides')
    driver = models.ForeignKey(Driver, null=True, blank=True, on_delete=models.SET_NULL, related_name='rides')
    declined_by = models.ManyToManyField(Driver, blank=True, related_name='declined_rides')
    customer_name = models.CharField(max_length=100, default='Customer', blank=True)
    customer_phone = models.CharField(max_length=20, blank=True, default='')
    rider_name = models.CharField(max_length=100, blank=True, null=True)
    rider_phone = models.CharField(max_length=20, blank=True, null=True)

    # Trip
    pickup_location = models.CharField(max_length=255)
    dropoff_location = models.CharField(max_length=255)
    pickup_lat = models.FloatField(null=True, blank=True)
    pickup_lon = models.FloatField(null=True, blank=True)
    dropoff_lat = models.FloatField(null=True, blank=True)
    dropoff_lon = models.FloatField(null=True, blank=True)
    route = models.JSONField(default=list, blank=True)
    distance_km = models.FloatField(default=0)
    duration_min = models.PositiveIntegerField(default=0)
    vehicle_type = models.CharField(max_length=10, choices=VEHICLE_CHOICES, default='boda')
    note = models.CharField(max_length=200, blank=True, default='')
    recipient_name = models.CharField(max_length=100, blank=True, default='')
    recipient_phone = models.CharField(max_length=20, blank=True, default='')
    scheduled_for = models.DateTimeField(null=True, blank=True)

    # Money
    estimated_cost = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    surge = models.FloatField(default=1)
    discount = models.PositiveIntegerField(default=0)
    promo = models.ForeignKey(PromoCode, null=True, blank=True, on_delete=models.SET_NULL)
    payment_method = models.CharField(max_length=10, choices=PAYMENT_CHOICES, default='cash')
    is_paid = models.BooleanField(default=False)
    driver_earnings = models.PositiveIntegerField(default=0)
    tip = models.PositiveIntegerField(default=0)

    # Electricity, filled in by energy.settle when the trip ends
    driven_km = models.FloatField(null=True, blank=True)
    battery_start = models.FloatField(null=True, blank=True)
    battery_end = models.FloatField(null=True, blank=True)
    energy_kwh = models.FloatField(null=True, blank=True)
    energy_source = models.CharField(max_length=8, blank=True, default='')
    energy_cost = models.PositiveIntegerField(null=True, blank=True)

    # Safety and feedback
    pin = models.CharField(max_length=4, default=new_pin)
    share_token = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    rating = models.PositiveSmallIntegerField(null=True, blank=True,
                                              validators=[MinValueValidator(1), MaxValueValidator(5)])
    feedback = models.CharField(max_length=300, blank=True, default='')

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending', db_index=True)
    cancelled_by = models.CharField(max_length=10, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    arrived_at = models.DateTimeField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.customer_name} - {self.pickup_location} to {self.dropoff_location}'


class WalletTransaction(models.Model):
    """Append-only ledger. A balance is always the sum of its rows."""
    KINDS = [('topup', 'Top-up'), ('ride', 'Ride payment'), ('earning', 'Ride earning'),
             ('commission', 'Commission'), ('tip', 'Tip')]
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='transactions')
    ride = models.ForeignKey(RideRequest, null=True, blank=True, on_delete=models.SET_NULL)
    kind = models.CharField(max_length=12, choices=KINDS)
    amount = models.IntegerField()
    description = models.CharField(max_length=120, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']

    @classmethod
    def balance(cls, user):
        return cls.objects.filter(user=user).aggregate(total=Sum('amount'))['total'] or 0


class SavedPlace(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='places')
    label = models.CharField(max_length=30)
    name = models.CharField(max_length=255)
    lat = models.FloatField()
    lon = models.FloatField()

    class Meta:
        ordering = ['id']
        constraints = [models.UniqueConstraint(fields=['user', 'label'], name='one_place_per_label')]


class ChatMessage(models.Model):
    ride = models.ForeignKey(RideRequest, on_delete=models.CASCADE, related_name='messages')
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    text = models.CharField(max_length=500)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['id']


class SOSAlert(models.Model):
    ride = models.ForeignKey(RideRequest, on_delete=models.CASCADE, related_name='alerts')
    raised_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    lat = models.FloatField(null=True, blank=True)
    lon = models.FloatField(null=True, blank=True)
    resolved = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
