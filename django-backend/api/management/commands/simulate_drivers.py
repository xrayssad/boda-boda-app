"""Drives the seeded demo drivers: they accept rides, follow the road, and finish trips."""
import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections
from django.utils import timezone

from api import energy, services
from api.errors import RideError
from api.geo import distance_km, get_route
from api.models import ChatMessage, Driver, RideRequest
from api.mqtt_service import mqtt_service

TICK = 2


def along(path, share):
    """Point at `share` (0 to 1) of a path's length."""
    legs = [distance_km(*a, *b) for a, b in zip(path, path[1:])]
    left = sum(legs) * share
    for (a, b), leg in zip(zip(path, path[1:]), legs):
        if leg and left <= leg:
            t = left / leg
            return a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
        left -= leg
    return tuple(path[-1])


class Command(BaseCommand):
    help = __doc__

    def add_arguments(self, parser):
        parser.add_argument('--leg-seconds', type=int, default=40, help='How long each leg takes on screen')
        parser.add_argument('--accept-after', type=int, default=5)
        parser.add_argument('--head-start', type=int, default=30,
                            help='Seconds a real driver nearby gets before a demo driver accepts')

    def handle(self, *args, **options):
        self.options, self.trips = options, {}
        self.stdout.write('Demo drivers are on the road. Press Ctrl+C to stop.')
        while True:
            try:
                close_old_connections()
                self.tick()
            except KeyboardInterrupt:
                return
            except Exception as error:  # keep the demo running
                self.stderr.write(f'{type(error).__name__}: {error}')
            time.sleep(TICK)

    def tick(self):
        bots = list(Driver.objects.filter(is_bot=True, is_online=True, is_verified=True).select_related('user'))
        wanted = {}
        for bot in bots:
            ride = bot.rides.filter(status__in=RideRequest.DRIVER_ACTIVE).first()
            if ride:
                self.drive(bot, ride)
            else:
                self.trips.pop(bot.pk, None)
                if bot.battery_kwh and (bot.battery_percent is None or bot.battery_percent < 20):
                    self.report(bot, bot.lat, bot.lon, 100)  # swapped for a full battery
                    continue
                for offer in services.offers_for(bot):
                    if offer.pk not in wanted or offer.away_km < wanted[offer.pk][1].away_km:
                        wanted[offer.pk] = (bot, offer)
        people = list(Driver.objects.filter(is_bot=False, is_online=True, is_verified=True))
        offered = {offer.pk for person in people for offer in services.offers_for(person)}
        for ride_id, (bot, offer) in wanted.items():
            wait = self.options['head_start'] if ride_id in offered else self.options['accept_after']
            if (timezone.now() - offer.created_at).total_seconds() < wait:
                continue
            try:
                ride = services.accept(bot, ride_id)
            except RideError:
                continue  # someone else was faster
            ChatMessage.objects.create(ride=ride, sender=bot.user, text='Habari! Nimepokea ombi lako, nakuja sasa.')
            mqtt_service.ride_changed(ride, 'message')
            self.stdout.write(f'{bot.user.get_full_name()} accepted ride #{ride_id}')

    def drive(self, bot, ride):
        trip = self.trips.get(bot.pk)
        if not trip or trip['key'] != (ride.pk, ride.status):
            if ride.status == 'accepted':
                path = get_route(bot.lat, bot.lon, ride.pickup_lat, ride.pickup_lon)['route']
            else:
                path = ride.route or [[ride.pickup_lat, ride.pickup_lon], [ride.dropoff_lat, ride.dropoff_lon]]
            trip = self.trips[bot.pk] = {'key': (ride.pk, ride.status), 'path': path, 'since': time.monotonic(),
                                        'battery': bot.battery_percent}
        elapsed = time.monotonic() - trip['since']
        if ride.status == 'arrived':
            if elapsed >= 8:
                services.start(bot, ride.pk, ride.pin)
            return
        share = min(1, elapsed / self.options['leg_seconds'])
        lat, lon = along(trip['path'], share)
        if bot.battery_kwh and trip['battery'] is not None:
            km = sum(distance_km(*a, *b) for a, b in zip(trip['path'], trip['path'][1:])) * share
            used = km * energy.TYPICAL_WH_PER_KM[bot.vehicle_type] / 1000 / bot.battery_kwh * 100
            self.report(bot, lat, lon, max(0, trip['battery'] - used))
        else:
            services.move_driver(bot, lat, lon)
        if share >= 1:
            step = services.arrive if ride.status == 'accepted' else services.complete
            step(bot, ride.pk)

    def report(self, bot, lat, lon, percent):
        energy.ingest(bot, [{'at': timezone.now(), 'lat': lat, 'lon': lon, 'battery_percent': percent}], 'demo')
