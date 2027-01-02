"""Demo accounts, drivers around Dodoma, and two weeks of sample rides. Safe to run again."""
import random
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from api import energy
from api.geo import POPULAR_PLACES, distance_km
from api.models import Driver, Profile, PromoCode, RideRequest, SavedPlace, WalletTransaction
from api.pricing import COMMISSION, fare_for

User = get_user_model()
PASSWORD = 'Twende2026!'

BOTS = [
    ('Hamisi Mdoe', 'boda', 'E-boda 72V', 'MC 412 DKE', -6.1763, 35.7502),
    ('Salma Kweka', 'boda', 'E-boda 72V', 'MC 887 DPA', -6.1712, 35.7611),
    ('Rashid Omari', 'boda', 'E-boda 60V', 'MC 230 CTM', -6.1851, 35.7446),
    ('Neema Chale', 'boda', 'E-boda 60V', 'MC 651 DLB', -6.2013, 35.7941),
    ('Iddi Mfaume', 'bajaji', 'E-bajaji 60V', 'MC 118 BQN', -6.1793, 35.7533),
    ('Kassim Lyimo', 'bajaji', 'E-bajaji 60V', 'MC 504 CRT', -6.1652, 35.7487),
    ('Grace Mushi', 'car', 'Toyota IST', 'T 482 DXC', -6.1741, 35.7566),
    ('Baraka Joseph', 'car', 'Toyota Passo', 'T 913 EAB', -6.1812, 35.7621),
    ('Peter Massawe', 'xl', 'Toyota Noah', 'T 276 DWQ', -6.1690, 35.7528),
]
BATTERY_KWH = {'boda': 3.0, 'bajaji': 7.0}  # the demo cars still run on petrol
REVIEWS = ['Safari salama kabisa', 'On time and polite', 'Alinipa helmet safi', 'Knows the shortcuts', '', '', '']


def make_user(username, name, phone='', email='', role='customer', **extra):
    first, _, last = name.partition(' ')
    user, created = User.objects.get_or_create(
        username=username, defaults={'first_name': first, 'last_name': last, 'email': email, **extra})
    if created:
        user.set_password(PASSWORD)
        user.save()
    if phone:
        Profile.objects.get_or_create(user=user, defaults={'phone': phone, 'role': role})
    return user


def make_driver(phone, name, vehicle, model, plate, lat, lon, **extra):
    user = make_user(phone, name, phone, role='driver')
    return Driver.objects.update_or_create(
        user=user, defaults={'vehicle_type': vehicle, 'vehicle_model': model, 'plate': plate,
                             'lat': lat, 'lon': lon, **extra})[0]


class Command(BaseCommand):
    help = __doc__

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEMO_MODE:
            raise CommandError('DEMO_MODE is off. Set DEMO_MODE=true to create accounts with a known password.')
        asha = make_user('+255700000001', 'Asha Mollel', '+255700000001', 'asha@example.com')
        juma = make_driver('+255700000002', 'Juma Rashidi', 'boda', 'E-boda 72V', 'MC 725 DNA',
                           -6.1779, 35.7489, is_verified=True, battery_kwh=BATTERY_KWH['boda'])
        make_user('demo-admin', 'Operations Desk', email='ops@example.com', is_staff=True)
        make_driver('+255700000003', 'Zuberi Hassan', 'boda', 'TVS Star 110', 'MC 339 DQF', None, None)
        bots = [make_driver(f'+2557000001{i:02d}', *bot, is_verified=True, is_online=True, is_bot=True,
                            battery_kwh=BATTERY_KWH.get(bot[1]))
                for i, bot in enumerate(BOTS)]
        others = [make_user(f'+2557000002{i:02d}', name, f'+2557000002{i:02d}')
                  for i, name in enumerate(['Fatuma Ally', 'John Mrema', 'Rehema Said', 'David Kimaro'])]

        for code, percent, cap, first in [('KARIBU50', 50, 3000, True), ('TWENDE20', 20, 2000, False)]:
            PromoCode.objects.get_or_create(code=code, defaults={
                'percent': percent, 'max_discount': cap, 'first_ride_only': first})
        for label, name, lat, lon in [('Home', 'Area D', -6.1613, 35.75815),
                                      ('Work', 'University of Dodoma (UDOM)', -6.2092, 35.80204)]:
            SavedPlace.objects.get_or_create(user=asha, label=label, defaults={'name': name, 'lat': lat, 'lon': lon})

        if not asha.rides.exists():
            self.sample_rides(asha, juma, bots, others)
            WalletTransaction.objects.create(user=asha, kind='topup', amount=30000, description='Sandbox top-up')
        for ride in RideRequest.objects.filter(driver__in=[juma, *bots], status='completed', energy_kwh=None):
            energy.settle(ride)
            ride.save(update_fields=energy.SETTLED)
        self.stdout.write(self.style.SUCCESS(
            f'Demo ready. Customer 0700000001, driver 0700000002, admin demo-admin. Password: {PASSWORD}'))

    def sample_rides(self, asha, juma, bots, others):
        rng = random.Random(7)
        town = [p for p in POPULAR_PLACES if p[1] == 'Dodoma']
        now = timezone.now()
        for days_ago in range(13, -1, -1):
            for n in range(rng.randint(7, 13)):
                driver = juma if n < 3 else rng.choice(bots)
                customer = asha if n == 0 and days_ago % 2 else rng.choice(others)
                a, b = rng.sample(town, 2)
                km = round(distance_km(a[3], a[4], b[3], b[4]) * 1.3, 1)
                minutes = max(2, round(km / 25 * 60))
                start = now - timedelta(days=days_ago)
                if days_ago:
                    start = start.replace(hour=rng.randint(4, 18), minute=rng.randint(0, 59))
                else:
                    start -= timedelta(minutes=rng.randint(60, 300))
                cancelled = rng.random() < 0.08
                fare = fare_for(driver.vehicle_type, km, minutes)
                stars = rng.choices([5, 4, 3], [8, 3, 1])[0]
                ride = RideRequest.objects.create(
                    customer=customer, customer_name=customer.get_full_name(), customer_phone=customer.username,
                    driver=driver, rider_name=driver.user.get_full_name(), rider_phone=driver.user.username,
                    pickup_location=a[0], pickup_lat=a[3], pickup_lon=a[4],
                    dropoff_location=b[0], dropoff_lat=b[3], dropoff_lon=b[4],
                    distance_km=km, duration_min=minutes, vehicle_type=driver.vehicle_type, estimated_cost=fare,
                    status='cancelled' if cancelled else 'completed',
                    cancelled_by='customer' if cancelled else '',
                    completed_at=None if cancelled else start + timedelta(minutes=minutes + 5),
                    is_paid=not cancelled, rating=None if cancelled else stars,
                    feedback='' if cancelled or stars < 4 else rng.choice(REVIEWS),
                    driver_earnings=0 if cancelled else fare - round(fare * COMMISSION))
                RideRequest.objects.filter(pk=ride.pk).update(created_at=start)
