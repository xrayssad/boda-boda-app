import tempfile
from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from . import energy, pricing
from .models import Driver, PromoCode, Quote, RideRequest, VehicleReading, WalletTransaction

User = get_user_model()
PICKUP = {'name': 'Nyerere Square', 'lat': -6.17858, 'lon': 35.74731}
DROPOFF = {'name': 'UDOM', 'lat': -6.2092, 'lon': 35.80204}
ROUTE = {'distance_km': 10.0, 'duration_min': 20, 'route': [[-6.17858, 35.74731], [-6.2092, 35.80204]],
         'estimated': False}


@patch.dict('os.environ', {'MQTT_DISABLED': '1'})
@override_settings(DEMO_MODE=True, PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class RideFlowTests(TestCase):
    def setUp(self):
        cache.clear()
        route = patch('api.geo.get_route', return_value=ROUTE)
        route.start()
        self.addCleanup(route.stop)
        self.customer = self.signup('Asha Mollel', '0711000001')
        self.driver = self.signup_driver('Juma Rashidi', '0711000002', 'MC 1 AAA')

    def signup(self, name, phone, **extra):
        client = APIClient()
        reply = client.post('/api/auth/register/', {'name': name, 'phone': phone, 'password': 'safari-njema-9',
                                                    **extra}, format='json')
        self.assertEqual(reply.status_code, 201, reply.data)
        client.credentials(HTTP_AUTHORIZATION='Token ' + reply.data['token'])
        client.user = User.objects.get(pk=reply.data['user']['id'])
        return client

    def signup_driver(self, name, phone, plate, vehicle='boda'):
        client = self.signup(name, phone, role='driver', vehicle_type=vehicle, vehicle_model='Boxer', plate=plate)
        Driver.objects.filter(user=client.user).update(is_verified=True, is_online=True, lat=-6.178, lon=35.748)
        return client

    def book(self, client=None, **extra):
        client = client or self.customer
        quote = client.post('/api/estimate/', {'pickup': PICKUP, 'dropoff': DROPOFF}, format='json')
        self.assertEqual(quote.status_code, 200, quote.data)
        return client.post('/api/request-ride/', {'quote_id': quote.data['quote_id'], 'vehicle_type': 'boda',
                                                  **extra}, format='json')

    def finish(self, ride):
        path = f"/api/rides/{ride['id']}"
        for step, body in (('accept', {}), ('arrive', {}), ('start', {'pin': ride['pin']}), ('complete', {})):
            reply = self.driver.post(f'{path}/{step}/', body, format='json')
            self.assertEqual(reply.status_code, 200, (step, reply.data))
        return RideRequest.objects.get(pk=ride['id'])

    def test_cash_ride_from_booking_to_rating(self):
        ride = self.book().data['ride']
        self.assertEqual(ride['fare'], 1000 + 600 * 10 + 30 * 20)
        offers = self.driver.get('/api/driver/offers/').data['offers']
        self.assertEqual([o['id'] for o in offers], [ride['id']])
        self.assertNotIn('pin', offers[0])
        self.assertNotIn('phone', offers[0]['customer'])
        done = self.finish(ride)
        self.assertEqual(done.driver_earnings, 6460)
        self.assertEqual(WalletTransaction.balance(self.driver.user), -1140)  # commission owed on cash
        rated = self.customer.post(f"/api/rides/{ride['id']}/rate/", {'rating': 5}, format='json')
        self.assertEqual(rated.status_code, 200)

    def test_wallet_ride_moves_money(self):
        self.assertEqual(self.book(payment_method='wallet').status_code, 400)
        self.customer.post('/api/wallet/top-up/', {'amount': 10000}, format='json')
        self.finish(self.book(payment_method='wallet').data['ride'])
        self.assertEqual(WalletTransaction.balance(self.customer.user), 10000 - 7600)
        self.assertEqual(WalletTransaction.balance(self.driver.user), 6460)

    def test_wrong_pin_does_not_start_ride(self):
        ride = self.book().data['ride']
        self.driver.post(f"/api/rides/{ride['id']}/accept/")
        self.driver.post(f"/api/rides/{ride['id']}/arrive/")
        wrong = '0000' if ride['pin'] != '0000' else '1111'
        self.assertEqual(self.driver.post(f"/api/rides/{ride['id']}/start/", {'pin': wrong}).status_code, 400)
        self.assertEqual(RideRequest.objects.get(pk=ride['id']).status, 'arrived')
        self.assertNotIn('pin', self.driver.get(f"/api/rides/{ride['id']}/").data['ride'])

    def test_only_one_driver_wins(self):
        rival = self.signup_driver('Hamisi', '0711000003', 'MC 2 BBB')
        ride = self.book().data['ride']
        self.assertEqual(self.driver.post(f"/api/rides/{ride['id']}/accept/").status_code, 200)
        self.assertEqual(rival.post(f"/api/rides/{ride['id']}/accept/").status_code, 409)

    def test_driver_cancel_returns_ride_to_queue(self):
        ride = self.book().data['ride']
        self.driver.post(f"/api/rides/{ride['id']}/accept/")
        self.driver.post(f"/api/rides/{ride['id']}/cancel/")
        self.assertEqual(RideRequest.objects.get(pk=ride['id']).status, 'pending')
        self.assertEqual(self.driver.get('/api/driver/offers/').data['offers'], [])

    def test_strangers_cannot_see_rides(self):
        ride = self.book().data['ride']
        stranger = self.signup('Mgeni', '0711000004')
        self.assertEqual(stranger.get(f"/api/rides/{ride['id']}/").status_code, 404)
        self.assertEqual(stranger.post(f"/api/rides/{ride['id']}/cancel/").status_code, 404)
        self.assertEqual(APIClient().get('/api/rides/').status_code, 401)
        self.assertEqual(self.customer.get('/api/ops/overview/').status_code, 403)

    def test_share_link_hides_private_details(self):
        ride = self.book().data['ride']
        self.driver.post(f"/api/rides/{ride['id']}/accept/")
        public = APIClient().get(f"/api/track/{ride['share_token']}/")
        self.assertEqual(public.data['ride']['driver']['name'], 'Juma')
        for secret in ('+255711000001', '+255711000002', 'Mollel', 'pin'):
            self.assertNotIn(secret, str(public.data))

    def test_promo_is_capped_and_single_use(self):
        PromoCode.objects.create(code='HALF', percent=50, max_discount=3000)
        ride = self.book(promo_code='half').data['ride']
        self.assertEqual((ride['fare'], ride['discount']), (4600, 3000))
        self.assertEqual(self.finish(ride).driver_earnings, 6460)  # promo does not cut driver pay
        self.assertEqual(self.book(promo_code='HALF').status_code, 400)

    def test_scheduled_ride_waits_for_its_time(self):
        later = timezone.now() + timedelta(hours=3)
        ride = self.book(scheduled_for=later.isoformat()).data['ride']
        self.assertEqual(self.driver.get('/api/driver/offers/').data['offers'], [])
        self.assertIsNone(self.customer.get('/api/rides/active/').data['ride'])
        RideRequest.objects.filter(pk=ride['id']).update(scheduled_for=timezone.now() + timedelta(minutes=10))
        self.assertEqual(len(self.driver.get('/api/driver/offers/').data['offers']), 1)

    def test_booking_limits(self):
        self.assertEqual(self.book().status_code, 201)
        self.assertEqual(self.book().status_code, 409)
        Quote.objects.update(created_at=timezone.now() - timedelta(hours=1))
        old = self.customer.post('/api/request-ride/', {'quote_id': str(Quote.objects.first().pk),
                                                        'vehicle_type': 'boda'}, format='json')
        self.assertEqual(old.status_code, 409)

    def test_new_driver_needs_approval(self):
        fresh = self.signup('Zuberi', '0711000005', role='driver', vehicle_type='boda', vehicle_model='TVS',
                            plate='MC 9 ZZZ')
        self.assertEqual(fresh.post('/api/driver/online/', {'online': True}, format='json').status_code, 403)

    def test_distance_does_not_hide_requests(self):
        ride = self.book().data['ride']
        me = Driver.objects.filter(user=self.driver.user)
        for lat, lon in ((-6.165, 39.202), (None, None)):  # Zanzibar, then no location at all
            me.update(lat=lat, lon=lon)
            offers = self.driver.get('/api/driver/offers/').data['offers']
            self.assertEqual([o['id'] for o in offers], [ride['id']])
            with override_settings(DISPATCH_RADIUS_KM=12):
                self.assertEqual(self.driver.get('/api/driver/offers/').data['offers'], [])
        self.finish(ride)

    def test_create_admin_once(self):
        with patch.dict('os.environ', {'ADMIN_USERNAME': 'meneja', 'ADMIN_PASSWORD': 'safari-njema-9'}):
            call_command('create_admin', stdout=StringIO())
        with patch.dict('os.environ', {'ADMIN_USERNAME': 'meneja', 'ADMIN_PASSWORD': 'nyingine-kabisa-7'}):
            call_command('create_admin', stdout=StringIO())
        reply = APIClient().post('/api/auth/login/', {'identifier': 'meneja', 'password': 'safari-njema-9'}, format='json')
        self.assertEqual(reply.data['user']['role'], 'admin')

    def test_chat_and_sos(self):
        ride = self.book().data['ride']
        self.driver.post(f"/api/rides/{ride['id']}/accept/")
        self.customer.post(f"/api/rides/{ride['id']}/messages/", {'text': 'Nipo getini'}, format='json')
        self.assertEqual(self.driver.get(f"/api/rides/{ride['id']}/messages/").data['messages'][0]['text'],
                         'Nipo getini')
        self.assertEqual(self.customer.post(f"/api/rides/{ride['id']}/sos/").status_code, 201)
        boss = User.objects.create_user('boss', password='x', is_staff=True)
        ops = APIClient()
        ops.force_authenticate(boss)
        self.assertEqual(len(ops.get('/api/ops/overview/').data['alerts']), 1)

    def test_login(self):
        client = APIClient()
        good = {'identifier': '0711 000 001', 'password': 'safari-njema-9'}
        self.assertEqual(client.post('/api/auth/login/', good).status_code, 200)
        self.assertEqual(client.post('/api/auth/login/', {**good, 'password': 'no'}).status_code, 400)
        with override_settings(DEMO_MODE=False):
            self.assertEqual(client.post('/api/auth/demo/', {'role': 'admin'}).status_code, 404)

    def test_surge_steps(self):
        self.assertEqual([pricing.surge_from(*pair) for pair in ((2, 0), (3, 3), (4, 2), (9, 3), (3, 9))],
                         [1.0, 1.2, 1.4, 1.6, 1.0])


@patch.dict('os.environ', {'MQTT_DISABLED': '1'})
class MetricsTests(TestCase):
    def read(self, token='secret'):
        return self.client.get('/metrics', headers={'Authorization': f'Bearer {token}'})

    def test_needs_the_token(self):
        self.assertEqual(self.read('').status_code, 404)  # none configured
        with override_settings(METRICS_TOKEN='secret'):
            self.assertEqual(self.client.get('/metrics').status_code, 401)
            self.assertEqual(self.read('wrong').status_code, 401)
            self.assertEqual(self.read().status_code, 200)

    def test_idle_scrapes_leave_the_database_asleep(self):
        with tempfile.TemporaryDirectory() as folder, override_settings(
                METRICS_TOKEN='secret', DEMO_MODE=False,
                CACHES={**settings.CACHES, 'metrics': {**settings.CACHES['metrics'], 'LOCATION': folder}}):
            first = self.read().content
            with self.assertNumQueries(0):
                self.assertEqual(self.read().content, first)
            self.client.post('/api/auth/register/', {
                'role': 'driver', 'name': 'Juma Rashidi', 'phone': '0712000111', 'password': 'Salama-2026!',
                'vehicle_type': 'boda', 'vehicle_model': 'Boxer', 'plate': 'MC 9 ZZZ'}, content_type='application/json')
            self.assertIn('MC 9 ZZZ', self.read().content.decode())

    @override_settings(METRICS_TOKEN='secret')
    def test_daily_figures_per_vehicle(self):
        customer = User.objects.create_user('c')
        driver = Driver.objects.create(user=User.objects.create_user('d', first_name='Juma'), plate='MC 1 AAA',
                                       vehicle_model='Boxer', is_verified=True, is_online=True)
        # 23:30 UTC is already the next day in Dar es Salaam.
        end = (timezone.now() - timedelta(days=3)).replace(hour=23, minute=30)
        date = timezone.localdate(end).isoformat()

        def ride(**extra):
            return RideRequest.objects.create(**{
                'customer': customer, 'driver': driver, 'status': 'completed', 'distance_km': 4.5,
                'estimated_cost': 3000, 'driver_earnings': 2550, 'started_at': end - timedelta(minutes=12),
                'completed_at': end, **extra})
        ride(rating=4)
        ride(rating=5)
        ride(vehicle_type='parcel')
        ride(status='cancelled')
        ride(completed_at=end - timedelta(days=60))
        ride(status='in_progress', completed_at=None)
        text = self.read().content.decode()
        who = 'driver="Juma",plate="MC 1 AAA",vehicle_type="boda"'
        for name, value in [('passenger_trips', 2.0), ('parcels', 1.0), ('distance_km', 13.5), ('trip_minutes', 36.0),
                            ('fares_tzs', 9000.0), ('driver_pay_tzs', 7650.0)]:
            self.assertIn(f'twendego_vehicle_day_{name}{{date="{date}",{who}}} {value}', text)
            self.assertIn(f'twendego_day_{name}{{date="{date}"}} {value}', text)
        self.assertIn(f'twendego_vehicle_status{{{who}}} 2.0', text)
        self.assertIn(f'twendego_vehicle_rating{{{who}}} 4.5', text)
        self.assertIn('twendego_rides_live{status="in_progress"} 1.0', text)
        self.assertNotIn('twendego_trip_fare_tzs{', text)  # these rides have no coordinates
        ride(pickup_location='Mikunguni', dropoff_location='Forodhani', pickup_lat=-6.1702, pickup_lon=39.2105,
             dropoff_lat=-6.1613, dropoff_lon=39.189)
        trips = [line for line in self.read().content.decode().splitlines() if line.startswith('twendego_trip_fare_tzs{')]
        self.assertEqual(len(trips), 1)
        for part in (f'date="{date}"', 'pickup="Mikunguni"', 'pickup_lat="-6.17020"', 'dropoff_lon="39.18900"', '} 3000.0'):
            self.assertIn(part, trips[0])

    @override_settings(METRICS_TOKEN='secret', ELECTRICITY_TZS_PER_KWH=400)
    def test_electricity(self):
        driver = Driver.objects.create(user=User.objects.create_user('e', first_name='Neema'), plate='MC 2 BBB',
                                       vehicle_model='E-boda', battery_kwh=3, battery_percent=55)
        end = timezone.now()
        ride = RideRequest(customer=User.objects.create_user('c'), driver=driver, status='completed', distance_km=10,
                           battery_start=70, battery_end=55, started_at=end - timedelta(minutes=20), completed_at=end)
        energy.settle(ride)
        ride.save()
        text = self.read().content.decode()
        self.assertIn('twendego_vehicle_battery_percent{driver="Neema",plate="MC 2 BBB",vehicle_type="boda"} 55.0', text)
        day = f'{{date="{timezone.localdate(end).isoformat()}"}}'
        self.assertIn(f'twendego_day_energy_kwh{day} 0.45', text)
        self.assertIn(f'twendego_day_energy_measured_km{day} 10.0', text)
        self.assertIn(f'twendego_day_energy_cost_tzs{day} 180.0', text)
        self.assertRegex(text, r'twendego_trip_energy_kwh\{battery_end="55",battery_start="70",.*source="battery".*\} 0.45')


@override_settings(ELECTRICITY_TZS_PER_KWH=400)
class EnergyTests(RideFlowTests):
    """The whole ride flow again on an electric vehicle, plus its electricity."""

    def setUp(self):
        super().setUp()
        Driver.objects.update(battery_kwh=3)
        self.vehicle = Driver.objects.get()
        self.ops = APIClient()
        self.ops.force_authenticate(User.objects.create_user('ops', is_staff=True))

    def trip(self, start=None, end=None):
        ride = self.book().data['ride']
        path = f"/api/rides/{ride['id']}"
        self.driver.post(f'{path}/accept/')
        self.driver.post(f'{path}/arrive/')
        started = self.driver.post(f'{path}/start/', {'pin': ride['pin'], 'battery_percent': start}, format='json')
        self.assertEqual(started.status_code, 200, started.data)
        return self.driver.post(f'{path}/complete/', {'battery_percent': end}, format='json')

    def past_trip(self, minutes=10):
        """A finished trip with time in it, still without readings."""
        ride = RideRequest.objects.get(pk=self.trip().data['ride']['id'])
        end = timezone.now() - timedelta(hours=1)
        RideRequest.objects.filter(pk=ride.pk).update(started_at=end - timedelta(minutes=minutes), completed_at=end)
        ride.refresh_from_db()
        return ride

    def readings(self, ride, **values):
        """One reading every 30 s from start to end; a value may be a function of the share of the trip done."""
        steps = int((ride.completed_at - ride.started_at).total_seconds() // 30)
        return [{'at': (ride.started_at + timedelta(seconds=30 * i)).isoformat(),
                 **{k: v(i / steps) if callable(v) else v for k, v in values.items()}} for i in range(steps + 1)]

    def send(self, readings, key=None):
        key = key or self.ops.post(f'/api/ops/drivers/{self.vehicle.pk}/device-key/').data['key']
        return APIClient().post('/api/telemetry/', {'readings': readings}, format='json', HTTP_X_DEVICE_KEY=key)

    def test_typed_battery(self):
        used = self.trip(80, 64).data['ride']['energy']
        self.assertEqual((used['kwh'], used['source'], used['cost'], used['wh_per_km']), (0.48, 'battery', 192, 48))

    def test_estimate_without_or_with_a_wrong_percent(self):
        for levels in ((None, None), (50, 90)):
            used = self.trip(*levels).data['ride']['energy']
            self.assertEqual((used['kwh'], used['source']), (0.4, 'estimate'))
        self.assertEqual(self.trip(50, 101).status_code, 400)

    def test_fuel_vehicle_has_no_electricity(self):
        Driver.objects.update(battery_kwh=None)
        ride = self.trip(80, 64).data['ride']
        self.assertIsNone(ride['energy'])

    def test_late_device_readings_replace_the_estimate(self):
        ride = self.past_trip()
        batch = self.readings(ride, lat=lambda s: -6.18 - 0.03 * s, lon=35.75, voltage=72, current=30,
                              battery_percent=lambda s: 80 - 10 * s)
        reply = self.send(batch)
        self.assertEqual(reply.status_code, 200, reply.data)
        ride.refresh_from_db()
        self.assertEqual(ride.energy_source, 'meter')
        self.assertAlmostEqual(ride.energy_kwh, 72 * 30 / 6 / 1000, places=3)  # 10 minutes
        self.assertAlmostEqual(ride.driven_km, 3.34, places=1)
        self.assertEqual((ride.battery_start, ride.battery_end), (80, 70))
        self.assertEqual(self.send(batch).status_code, 200)  # sent twice, stored once
        self.assertEqual(VehicleReading.objects.filter(source='device').count(), len(batch))

        points = self.ops.get(f'/api/ops/rides/{ride.pk}/trail/').data['points']
        self.assertEqual(len(points), len(batch))
        self.assertEqual(points[10]['battery_percent'], 75)
        total = self.ops.get('/api/ops/energy/', {'days': 2}).data
        self.assertEqual((total['summary']['kwh'], total['summary']['measured_percent']), (0.36, 100))

    def test_readings_with_a_hole_are_not_trusted(self):
        ride = self.past_trip()
        batch = self.readings(ride, voltage=72, current=30)
        self.send(batch[:5] + batch[-5:])
        ride.refresh_from_db()
        self.assertEqual(ride.energy_source, 'estimate')

    def test_battery_swap_mid_trip(self):
        ride = self.past_trip()
        self.send(self.readings(ride, battery_percent=lambda s: 20 - 10 * s if s < .5 else 100 - 10 * (s - .5)))
        ride.refresh_from_db()
        self.assertAlmostEqual(ride.energy_kwh, (4.5 + 5) / 100 * 3, places=2)

    def test_old_batch_does_not_move_the_vehicle_back(self):
        now = timezone.now()
        self.send([{'at': now.isoformat(), 'lat': -6.2, 'lon': 35.8, 'battery_percent': 40}])
        self.send([{'at': (now - timedelta(hours=2)).isoformat(), 'lat': -6.1, 'lon': 35.7, 'battery_percent': 90}])
        self.vehicle.refresh_from_db()
        self.assertEqual((self.vehicle.lat, self.vehicle.battery_percent), (-6.2, 40))

    def test_telemetry_refuses_bad_input(self):
        now = timezone.now().isoformat()
        self.assertEqual(self.send([{'at': now}], key='wrong').status_code, 401)
        for bad in ([], [{'lat': -6}], [{'at': now, 'lat': -6}], [{'at': now, 'voltage': 'nan'}],
                    [{'at': '2020-01-01T00:00:00Z'}], ['x']):
            self.assertEqual(self.send(bad).status_code, 400, bad)
        self.assertEqual(VehicleReading.objects.count(), 0)

    def test_only_operations_see_trails(self):
        ride = self.past_trip()
        for client in (self.customer, self.driver):
            for url in (f'/api/ops/rides/{ride.pk}/trail/', '/api/ops/energy/'):
                self.assertEqual(client.get(url).status_code, 403)
        seen = self.customer.get(f'/api/rides/{ride.pk}/').data['ride']
        self.assertNotIn('energy', seen)

    def test_phone_leaves_a_trail_only_during_rides(self):
        here = {'lat': -6.18, 'lon': 35.75, 'speed_kmh': 20}
        self.driver.post('/api/driver/location/', here, format='json')
        self.assertEqual(VehicleReading.objects.count(), 0)
        ride = self.book().data['ride']
        self.driver.post(f"/api/rides/{ride['id']}/accept/")
        for _ in range(2):  # the second comes too soon to keep
            self.assertEqual(self.driver.post('/api/driver/location/', here, format='json').status_code, 200)
        self.assertEqual(VehicleReading.objects.count(), 1)

    def test_short_battery_warns_but_still_offers(self):
        Driver.objects.update(battery_percent=5)
        self.book()
        offers = self.driver.get('/api/driver/offers/').data['offers']
        self.assertEqual([o['battery_short'] for o in offers], [True])
        row = self.ops.get('/api/ops/overview/').data['drivers'][0]
        self.assertEqual((row['range_km'], row['warnings']), (3.8, ['low_battery']))
