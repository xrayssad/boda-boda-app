from collections import defaultdict
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Avg, Count, Q, Sum
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, BasePermission, IsAdminUser
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle

from . import geo, pricing, services
from .errors import RideError
from .models import (ChatMessage, Driver, Quote, RideRequest, SavedPlace, SOSAlert, WalletTransaction)
from .mqtt_service import mqtt_service
from .serializers import (BookSerializer, EstimateSerializer, LocationSerializer, RateSerializer, RegisterSerializer,
                          SavedPlaceSerializer, TransactionSerializer, clean_phone, driver_stats, message_data,
                          public_track_data, ride_data, user_data)

User = get_user_model()


class _Throttle(SimpleRateThrottle):
    def get_cache_key(self, request, view):
        ident = request.user.pk if request.user.is_authenticated else self.get_ident(request)
        return self.cache_format % {'scope': self.scope, 'ident': ident}


class AuthThrottle(_Throttle):
    scope = 'auth'


class MapsThrottle(_Throttle):
    scope = 'maps'


class SearchThrottle(_Throttle):
    scope = 'search'


class PinThrottle(_Throttle):
    scope = 'pin'


class IsDriver(BasePermission):
    message = 'This is for driver accounts.'

    def has_permission(self, request, view):
        return request.user.is_authenticated and hasattr(request.user, 'driver')


def ok(status=200, **data):
    return Response({'success': True, **data}, status=status)


def valid(serializer_class, data):
    serializer = serializer_class(data=data)
    serializer.is_valid(raise_exception=True)
    return serializer


def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


# ── Accounts ─────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([AllowAny])
def health(request):
    return ok(status_text='ok', demo_mode=settings.DEMO_MODE)


def _session(user, status=200):
    token, _ = Token.objects.get_or_create(user=user)
    return ok(status=status, token=token.key, user=user_data(user))


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AuthThrottle])
def register(request):
    return _session(valid(RegisterSerializer, request.data).save(), status=201)


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AuthThrottle])
def login(request):
    identifier = str(request.data.get('identifier', '')).strip()
    if '@' in identifier:
        user = User.objects.filter(email__iexact=identifier).first()
    else:
        try:
            identifier = clean_phone(identifier)
        except Exception:
            pass  # admins sign in with a plain username
        user = User.objects.filter(username=identifier).first()
    if not user or not user.is_active or not user.check_password(str(request.data.get('password', ''))):
        raise RideError('Wrong phone, email or password.')
    return _session(user)


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AuthThrottle])
def demo_login(request):
    names = {'customer': '+255700000001', 'driver': '+255700000002', 'admin': 'demo-admin'}
    user = User.objects.filter(username=names.get(request.data.get('role'), '')).first()
    if not settings.DEMO_MODE or not user:
        raise RideError('Demo accounts are not available here.', 404)
    return _session(user)


@api_view(['POST'])
def logout(request):
    Driver.objects.filter(user=request.user).update(is_online=False)
    Token.objects.filter(user=request.user).delete()
    return ok()


@api_view(['GET', 'PATCH'])
def me(request):
    user = request.user
    if request.method == 'PATCH':
        name = str(request.data.get('name', '')).strip()
        if name:
            first, _, last = name.partition(' ')
            user.first_name, user.last_name = first[:150], last[:150]
            user.save()
        if 'emergency_contact' in request.data and hasattr(user, 'profile'):
            contact = request.data['emergency_contact']
            user.profile.emergency_contact = clean_phone(contact) if contact else ''
            user.profile.save()
    return ok(user=user_data(user))


@api_view(['GET', 'POST'])
def places(request):
    if request.method == 'POST':
        data = valid(SavedPlaceSerializer, request.data).validated_data
        SavedPlace.objects.update_or_create(user=request.user, label=data['label'], defaults=data)
    return ok(places=SavedPlaceSerializer(request.user.places.all(), many=True).data)


@api_view(['DELETE'])
def place_detail(request, place_id):
    request.user.places.filter(pk=place_id).delete()
    return ok()


# ── Maps and prices (open, so visitors can check a fare first) ──

@api_view(['GET'])
@permission_classes([AllowAny])
@throttle_classes([SearchThrottle])
def search_locations(request):
    return ok(locations=geo.search_places(request.GET.get('q', '')[:100],
                                          number(request.GET.get('lat')), number(request.GET.get('lon')),
                                          quick='quick' in request.GET))


@api_view(['GET'])
@permission_classes([AllowAny])
@throttle_classes([MapsThrottle])
def reverse_location(request):
    point = valid(LocationSerializer, request.GET).validated_data
    return ok(location=geo.reverse_place(point['lat'], point['lon']))


@api_view(['GET'])
@permission_classes([AllowAny])
def nearby_drivers(request):
    """Anonymous vehicle dots for the map, rounded to about 10 m."""
    lat, lon = number(request.GET.get('lat')), number(request.GET.get('lon'))
    if lat is None or lon is None:
        raise RideError('lat and lon are required.')
    free = Driver.objects.filter(is_online=True, is_verified=True, lat__isnull=False).exclude(
        rides__status__in=RideRequest.DRIVER_ACTIVE)
    near = [(geo.distance_km(lat, lon, d.lat, d.lon), d) for d in free]
    near = sorted((pair for pair in near if pair[0] <= 10), key=lambda pair: pair[0])[:25]
    return ok(drivers=[{'vehicle_type': d.vehicle_type, 'lat': round(d.lat, 4), 'lon': round(d.lon, 4),
                        'heading': d.heading, 'eta_min': geo.eta_minutes(lat, lon, d.lat, d.lon)}
                       for _, d in near])


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([MapsThrottle])
def estimate(request):
    data = valid(EstimateSerializer, request.data).validated_data
    pickup, dropoff = dict(data['pickup']), dict(data['dropoff'])
    straight = geo.distance_km(pickup['lat'], pickup['lon'], dropoff['lat'], dropoff['lon'])
    if straight < 0.1:
        raise RideError('Pickup and destination are the same place.')
    if straight > 150:
        raise RideError('This trip is too long. TwendeGo covers trips up to 150 km.')
    trip = geo.get_route(pickup['lat'], pickup['lon'], dropoff['lat'], dropoff['lon'])
    surge = pricing.current_surge(pickup['lat'], pickup['lon'])
    fares = {kind: pricing.fare_for(kind, trip['distance_km'], trip['duration_min'], surge)
             for kind in pricing.FARES}
    quote = Quote.objects.create(pickup=pickup, dropoff=dropoff, distance_km=trip['distance_km'],
                                 duration_min=trip['duration_min'], route=trip['route'], surge=surge, fares=fares)
    return ok(quote_id=quote.id, surge=surge, **trip,
              options=[{'vehicle_type': kind, 'fare': fare, 'seats': pricing.FARES[kind]['seats']}
                       for kind, fare in fares.items()])


@api_view(['GET'])
def directions(request):
    points = [number(request.GET.get(key)) for key in ('from_lat', 'from_lon', 'to_lat', 'to_lon')]
    if None in points:
        raise RideError('from_lat, from_lon, to_lat and to_lon are required.')
    return ok(**geo.get_route(*points))


# ── Rides ────────────────────────────────────────────────

def _my_ride(request, ride_id):
    """The ride and this user's side of it. Strangers get the same 404 as a missing ride."""
    ride = RideRequest.objects.select_related('driver', 'customer').filter(pk=ride_id).first()
    if ride and ride.customer_id == request.user.id:
        return ride, 'customer'
    if ride and ride.driver and ride.driver.user_id == request.user.id:
        return ride, 'driver'
    if ride and request.user.is_staff:
        return ride, 'admin'
    raise RideError('Ride not found.', 404)


@api_view(['POST'])
def request_ride(request):
    if not hasattr(request.user, 'profile'):
        raise RideError('Use a customer account to book rides.', 403)
    ride = services.book(request.user, **valid(BookSerializer, request.data).validated_data)
    return ok(status=201, ride=ride_data(ride, 'customer', detail=True))


@api_view(['GET'])
def check_promo(request):
    promo = services.check_promo(request.user, request.GET.get('code', ''))
    return ok(code=promo.code, percent=promo.percent, max_discount=promo.max_discount)


@api_view(['GET'])
def my_rides(request):
    if hasattr(request.user, 'driver'):
        rides, viewer = request.user.driver.rides, 'driver'
    else:
        rides, viewer = request.user.rides, 'customer'
    return ok(rides=[ride_data(r, viewer) for r in rides.select_related('driver')[:50]])


@api_view(['GET'])
def active_ride(request):
    """The ride happening now. Scheduled rides appear here shortly before pickup."""
    if hasattr(request.user, 'driver'):
        ride = request.user.driver.rides.filter(status__in=RideRequest.DRIVER_ACTIVE).first()
        return ok(ride=ride and ride_data(ride, 'driver', detail=True))
    mine = request.user.rides.select_related('driver')
    ride = mine.filter(services.due_now(), status__in=RideRequest.ACTIVE).first()
    return ok(ride=ride and ride_data(ride, 'customer', detail=True))


@api_view(['GET'])
def ride_detail(request, ride_id):
    ride, viewer = _my_ride(request, ride_id)
    return ok(ride=ride_data(ride, viewer, detail=True))


@api_view(['PUT', 'POST'])
def cancel_ride(request, ride_id):
    services.cancel(request.user, ride_id)
    return ok()


@api_view(['POST'])
def rate_ride(request, ride_id):
    services.rate(request.user, ride_id, **valid(RateSerializer, request.data).validated_data)
    return ok()


@api_view(['GET', 'POST'])
def messages(request, ride_id):
    ride, viewer = _my_ride(request, ride_id)
    if request.method == 'POST':
        text = str(request.data.get('text', '')).strip()[:500]
        if viewer == 'admin' or ride.status not in RideRequest.DRIVER_ACTIVE:
            raise RideError('Chat is open only during a ride.')
        if not text:
            raise RideError('Write a message first.')
        ChatMessage.objects.create(ride=ride, sender=request.user, text=text)
        mqtt_service.ride_changed(ride, 'message')
    return ok(messages=[message_data(m, request.user) for m in ride.messages.all()])


@api_view(['POST'])
def sos(request, ride_id):
    ride, viewer = _my_ride(request, ride_id)
    if viewer == 'admin' or ride.status not in RideRequest.DRIVER_ACTIVE:
        raise RideError('SOS works during a ride. In an emergency, call 112.')
    services.raise_sos(request.user, ride, number(request.data.get('lat')), number(request.data.get('lon')))
    return ok(status=201)


@api_view(['GET'])
@permission_classes([AllowAny])
def track(request, token):
    ride = RideRequest.objects.select_related('driver').filter(share_token=token).first()
    if not ride:
        raise RideError('This trip link is not valid.', 404)
    return ok(ride=public_track_data(ride))


# ── Driver ───────────────────────────────────────────────

@api_view(['POST'])
@permission_classes([IsDriver])
def driver_online(request):
    driver = request.user.driver
    online = bool(request.data.get('online'))
    if online and not driver.is_verified:
        raise RideError('Your account is waiting for approval. You can go online once it is approved.', 403)
    if not online and driver.rides.filter(status__in=RideRequest.DRIVER_ACTIVE).exists():
        raise RideError('Finish your current ride before going offline.')
    driver.is_online = online
    driver.save(update_fields=['is_online'])
    return ok(is_online=online)


@api_view(['POST'])
@permission_classes([IsDriver])
def driver_location(request):
    services.move_driver(request.user.driver, **valid(LocationSerializer, request.data).validated_data)
    return ok()


@api_view(['GET'])
@permission_classes([IsDriver])
def driver_offers(request):
    return ok(offers=[ride_data(r, 'offer') for r in services.offers_for(request.user.driver)[:10]])


@api_view(['PUT', 'POST'])
@permission_classes([IsDriver])
def accept_ride(request, ride_id):
    ride = services.accept(request.user.driver, ride_id)
    return ok(ride=ride_data(ride, 'driver', detail=True))


@api_view(['POST'])
@permission_classes([IsDriver])
def decline_ride(request, ride_id):
    ride = RideRequest.objects.filter(pk=ride_id, status='pending').first()
    if ride:
        ride.declined_by.add(request.user.driver)
    return ok()


@api_view(['PUT', 'POST'])
@permission_classes([IsDriver])
def arrive_ride(request, ride_id):
    return ok(ride=ride_data(services.arrive(request.user.driver, ride_id), 'driver', detail=True))


@api_view(['PUT', 'POST'])
@permission_classes([IsDriver])
@throttle_classes([PinThrottle])
def start_ride(request, ride_id):
    ride = services.start(request.user.driver, ride_id, request.data.get('pin', ''))
    return ok(ride=ride_data(ride, 'driver', detail=True))


@api_view(['PUT', 'POST'])
@permission_classes([IsDriver])
def complete_ride(request, ride_id):
    return ok(ride=ride_data(services.complete(request.user.driver, ride_id), 'driver', detail=True))


def _daily(rides, field, days):
    """One value per local day, oldest first, with zero for quiet days."""
    today = timezone.localdate()
    start = today - timedelta(days=days - 1)
    totals = defaultdict(lambda: [0, 0])
    for done, amount in rides.filter(completed_at__date__gte=start).values_list('completed_at', field):
        day = totals[timezone.localtime(done).date()]
        day[0] += int(amount)
        day[1] += 1
    return [{'date': day.isoformat(), 'amount': totals[day][0], 'rides': totals[day][1]}
            for day in (start + timedelta(days=i) for i in range(days))]


@api_view(['GET'])
@permission_classes([IsDriver])
def driver_earnings(request):
    driver = request.user.driver
    done = driver.rides.filter(status='completed')
    days = _daily(done, 'driver_earnings', 7)
    return ok(days=days, today=days[-1], week={'amount': sum(d['amount'] for d in days),
                                               'rides': sum(d['rides'] for d in days)},
              tips=done.aggregate(t=Sum('tip'))['t'] or 0, balance=WalletTransaction.balance(request.user),
              commission_percent=round(pricing.COMMISSION * 100),
              reviews=[{'rating': r.rating, 'feedback': r.feedback, 'date': r.completed_at}
                       for r in done.exclude(feedback='').exclude(rating=None)[:5]],
              **driver_stats(driver))


# ── Wallet ───────────────────────────────────────────────

@api_view(['GET'])
def wallet(request):
    return ok(balance=WalletTransaction.balance(request.user), can_top_up=settings.DEMO_MODE,
              transactions=TransactionSerializer(request.user.transactions.all()[:50], many=True).data)


@api_view(['POST'])
def top_up(request):
    """Sandbox only. A real top-up is credited by the payment provider's callback."""
    if not settings.DEMO_MODE:
        raise RideError('Top-ups are not connected to a payment provider yet.', 503)
    amount = number(request.data.get('amount'))
    if amount is None or not 1000 <= amount <= 500000:
        raise RideError('Enter an amount between TSh 1,000 and TSh 500,000.')
    WalletTransaction.objects.create(user=request.user, kind='topup', amount=int(amount),
                                     description='Sandbox top-up')
    return ok(status=201, balance=WalletTransaction.balance(request.user))


# ── Operations ───────────────────────────────────────────

@api_view(['GET'])
@permission_classes([IsAdminUser])
def ops_overview(request):
    today = timezone.localdate()
    rides = RideRequest.objects.exclude(customer=None)
    done_today = rides.filter(status='completed', completed_at__date=today)
    asked_today = rides.filter(created_at__date=today).aggregate(
        total=Count('id'), cancelled=Count('id', filter=Q(status='cancelled')))
    gross = done_today.aggregate(fares=Sum('estimated_cost'), discounts=Sum('discount'), pay=Sum('driver_earnings'))
    live = rides.filter(services.due_now(), status__in=RideRequest.ACTIVE).select_related('driver')
    drivers = Driver.objects.select_related('user__profile')
    busy = set(live.exclude(driver=None).values_list('driver_id', flat=True))
    return ok(
        kpis={
            'live_rides': live.count(),
            'drivers_online': drivers.filter(is_online=True).count(),
            'completed_today': done_today.count(),
            'cancelled_today': asked_today['cancelled'], 'requested_today': asked_today['total'],
            'fares_today': int(gross['fares'] or 0),
            'net_today': int(gross['fares'] or 0) - (gross['pay'] or 0),
            'rating': round(rides.aggregate(r=Avg('rating'))['r'] or 0, 1) or None,
        },
        days=_daily(rides.filter(status='completed'), 'estimated_cost', 14),
        vehicles=list(rides.filter(status='completed').values('vehicle_type').annotate(rides=Count('id'))
                      .order_by('-rides')),
        live=[ride_data(r, 'admin') for r in live[:50]],
        drivers=[{'id': d.id, 'name': d.user.get_full_name(), 'phone': d.user.profile.phone, 'plate': d.plate,
                  'vehicle_type': d.vehicle_type, 'vehicle_model': d.vehicle_model, 'lat': d.lat, 'lon': d.lon,
                  'heading': d.heading, 'is_online': d.is_online, 'is_verified': d.is_verified,
                  'busy': d.id in busy, **driver_stats(d)} for d in drivers[:200]],
        alerts=[{'id': a.id, 'ride': a.ride_id, 'by': a.raised_by.get_full_name(), 'lat': a.lat, 'lon': a.lon,
                 'created_at': a.created_at, 'share_token': str(a.ride.share_token)}
                for a in SOSAlert.objects.filter(resolved=False).select_related('ride', 'raised_by')])


@api_view(['POST'])
@permission_classes([IsAdminUser])
def ops_verify_driver(request, driver_id):
    verified = bool(request.data.get('verified', True))
    changes = {'is_verified': verified} if verified else {'is_verified': False, 'is_online': False}
    if not Driver.objects.filter(pk=driver_id).update(**changes):
        raise RideError('Driver not found.', 404)
    return ok()


@api_view(['POST'])
@permission_classes([IsAdminUser])
def ops_resolve_alert(request, alert_id):
    SOSAlert.objects.filter(pk=alert_id).update(resolved=True)
    return ok()
