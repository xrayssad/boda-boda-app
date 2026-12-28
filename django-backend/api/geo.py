"""Places, routes and distances. Every network call has an offline fallback."""
import json
import logging
import math
import urllib.parse
import urllib.request

from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

# (name, city, kind, lat, lon), geocoded from OpenStreetMap
POPULAR_PLACES = [
    ('University of Dodoma (UDOM)', 'Dodoma', 'university', -6.2092, 35.80204),
    ('Nyerere Square', 'Dodoma', 'landmark', -6.17858, 35.74731),
    ('Dodoma Railway Station', 'Dodoma', 'station', -6.18394, 35.74938),
    ('Dodoma Airport', 'Dodoma', 'airport', -6.17015, 35.75462),
    ('Bunge la Tanzania', 'Dodoma', 'landmark', -6.18059, 35.75638),
    ('Benjamin Mkapa Hospital', 'Dodoma', 'hospital', -6.23006, 35.84728),
    ('Jamhuri Stadium', 'Dodoma', 'landmark', -6.17321, 35.74394),
    ('Makole', 'Dodoma', 'area', -6.1743, 35.75806),
    ('Area C', 'Dodoma', 'area', -6.16709, 35.74439),
    ('Area D', 'Dodoma', 'area', -6.1613, 35.75815),
    ('Nzuguni', 'Dodoma', 'area', -6.12855, 35.82918),
    ('Kikuyu', 'Dodoma', 'area', -6.20163, 35.72895),
    ('Ihumwa', 'Dodoma', 'area', -6.1599, 35.89433),
    ('Mtumba Government City', 'Dodoma', 'landmark', -6.13993, 35.93793),
    ('Ipagala', 'Dodoma', 'area', -6.15804, 35.78122),
    ('Kisasa', 'Dodoma', 'area', -6.17085, 35.78984),
    ('Kariakoo', 'Dar es Salaam', 'market', -6.82042, 39.27581),
    ('Mlimani City', 'Dar es Salaam', 'mall', -6.77179, 39.22161),
    ('University of Dar es Salaam', 'Dar es Salaam', 'university', -6.78002, 39.20521),
    ('Ubungo', 'Dar es Salaam', 'area', -6.79362, 39.20966),
    ('Mwenge', 'Dar es Salaam', 'station', -6.76443, 39.22966),
    ('Masaki', 'Dar es Salaam', 'area', -6.75762, 39.27683),
    ('Mikocheni', 'Dar es Salaam', 'area', -6.7637, 39.25425),
    ('Sinza', 'Dar es Salaam', 'area', -6.78305, 39.22364),
    ('Mbezi Beach', 'Dar es Salaam', 'beach', -6.71785, 39.23449),
    ('Julius Nyerere International Airport', 'Dar es Salaam', 'airport', -6.87419, 39.20752),
    ('Muhimbili National Hospital', 'Dar es Salaam', 'hospital', -6.80826, 39.27233),
    ('Coco Beach', 'Dar es Salaam', 'beach', -6.76908, 39.28219),
    ('Tabata', 'Dar es Salaam', 'area', -6.82815, 39.22621),
    ('Clock Tower', 'Arusha', 'landmark', -3.37237, 36.69447),
    ('Arusha Airport', 'Arusha', 'airport', -3.36684, 36.62572),
    ('Njiro', 'Arusha', 'area', -3.43019, 36.70711),
    ('Rock City Mall', 'Mwanza', 'mall', -2.50044, 32.90204),
    ('Mwanza Airport', 'Mwanza', 'airport', -2.44626, 32.93135),
    ('Stone Town', 'Zanzibar', 'landmark', -6.16265, 39.18966),
    ('Nungwi', 'Zanzibar', 'beach', -5.72723, 39.2992),
]


def _get_json(url, timeout):
    request = urllib.request.Request(url, headers={'User-Agent': 'BodaBodaApp'})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode())


def distance_km(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 6371 * 2 * math.asin(math.sqrt(a))


def eta_minutes(lat1, lon1, lat2, lon2):
    """Rough city ETA: road distance is about 1.3x straight line, at 25 km/h."""
    return max(1, round(distance_km(lat1, lon1, lat2, lon2) * 1.3 / 25 * 60))


def get_route(lat1, lon1, lat2, lon2):
    """Road route from OSRM, or a straight-line estimate when it is unreachable."""
    key = f'route:{lat1:.4f},{lon1:.4f},{lat2:.4f},{lon2:.4f}'
    cached = cache.get(key)
    if cached:
        return cached
    try:
        data = _get_json(f'{settings.OSRM_URL}/route/v1/driving/{lon1},{lat1};{lon2},{lat2}'
                         '?overview=full&geometries=geojson', timeout=5)
        best = data['routes'][0]
        result = {
            'distance_km': round(best['distance'] / 1000, 2),
            'duration_min': max(1, round(best['duration'] / 60)),
            'route': [[round(lat, 5), round(lon, 5)] for lon, lat in best['geometry']['coordinates']],
            'estimated': False,
        }
        cache.set(key, result, 3600)
        return result
    except Exception as error:
        logger.warning('OSRM unavailable, using straight line: %s', error)
        straight = distance_km(lat1, lon1, lat2, lon2)
        return {
            'distance_km': round(straight * 1.3, 2),
            'duration_min': eta_minutes(lat1, lon1, lat2, lon2),
            'route': [[lat1, lon1], [lat2, lon2]],
            'estimated': True,
        }


def _place(name, city, kind, lat, lon):
    return {'name': name, 'address': f'{name}, {city}', 'city': city, 'kind': kind, 'lat': lat, 'lon': lon}


def search_places(query, lat=None, lon=None, quick=False):
    """`quick` answers from our own list only, for instant type-ahead."""
    query = query.strip()
    places = [_place(*p) for p in POPULAR_PLACES]
    if len(query) >= 2:
        places = [p for p in places if query.lower() in p['address'].lower()]
    if lat is not None and lon is not None:
        places.sort(key=lambda p: distance_km(lat, lon, p['lat'], p['lon']))
    if quick or len(query) < 3 or len(places) >= 6:
        return places[:8]

    key = 'search:' + urllib.parse.quote(query.lower())
    remote = cache.get(key)
    if remote is None:
        try:
            params = urllib.parse.urlencode({'q': query, 'format': 'json', 'limit': 8, 'countrycodes': 'tz'})
            remote = [{
                'name': item['display_name'].split(',')[0],
                'address': ', '.join(item['display_name'].split(', ')[:4]),
                'city': '', 'kind': item.get('type', ''),
                'lat': float(item['lat']), 'lon': float(item['lon']),
            } for item in _get_json(f'{settings.NOMINATIM_URL}/search?{params}', timeout=6)]
            cache.set(key, remote, 86400)
        except Exception as error:
            logger.warning('Nominatim search failed: %s', error)
            remote = []
    for item in remote:
        if all(distance_km(item['lat'], item['lon'], p['lat'], p['lon']) > 0.15 for p in places):
            places.append(item)
    return places[:8]


def reverse_place(lat, lon):
    key = f'reverse:{lat:.4f},{lon:.4f}'
    found = cache.get(key)
    if found:
        return found
    try:
        params = urllib.parse.urlencode({'lat': lat, 'lon': lon, 'format': 'json', 'zoom': 18})
        parts = _get_json(f'{settings.NOMINATIM_URL}/reverse?{params}', timeout=6)['display_name'].split(', ')
        found = {'name': parts[0], 'address': ', '.join(parts[:4]), 'lat': lat, 'lon': lon}
        cache.set(key, found, 86400)
        return found
    except Exception as error:
        logger.warning('Nominatim reverse failed: %s', error)
        near = min(POPULAR_PLACES, key=lambda p: distance_km(lat, lon, p[3], p[4]))
        gap = distance_km(lat, lon, near[3], near[4])
        name = f'Near {near[0]}' if gap < 2 else f'{lat:.4f}, {lon:.4f}'
        return {'name': name, 'address': near[1] if gap < 50 else '', 'lat': lat, 'lon': lon}
