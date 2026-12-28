import { useEffect, useRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.browser';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Vehicle from './Vehicle';
import { DODOMA } from '../lib/format';

const artCache = {};
const art = (type) => (artCache[type] ||= renderToStaticMarkup(<Vehicle type={type} className="" />));

const icon = (html, size, className = '') => L.divIcon({ html, className: `map-pin ${className}`, iconSize: [size, size] });

function pointIcon(kind, name) {
  const tag = document.createElement('span');
  tag.className = 'map-tag';
  tag.textContent = name;
  return icon(`<span class="map-${kind}"></span>${name ? tag.outerHTML : ''}`, 26);
}

function vehicleIcon({ type, mine, off, busy }) {
  const paint = mine || busy ? 'style="--accent:#0b1b40;--hub:#ffb703"' : '';
  const state = `${mine ? 'is-mine' : ''} ${off ? 'is-off' : ''} ${busy ? 'is-busy' : ''}`;
  return icon(`<span class="map-car ${state}" ${paint}>${art(type)}</span>`, mine ? 46 : 34, 'gliding');
}

/**
 * pickup/dropoff: {lat, lon, name}; route: [[lat, lon]]; vehicles: [{id, type, lat, lon, mine, title}]
 * The camera refits only when `fitKey` changes, so live updates never fight the user's panning.
 */
export default function MapView({
  pickup, dropoff, route, vehicles = [], center = DODOMA, fitKey = '', onPick, picking,
  scrollZoom = true, padding = 60, className = '', label = 'Map',
}) {
  const box = useRef(null);
  const map = useRef(null);
  const layers = useRef({ cars: new Map() });
  const frame = useRef(null);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    const instance = L.map(box.current, { zoomControl: false, scrollWheelZoom: scrollZoom })
      .setView([center.lat, center.lon], 14);
    L.control.zoom({ position: 'bottomright' }).addTo(instance);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(instance);
    instance.on('click', (e) => pick.current?.({ lat: e.latlng.lat, lon: e.latlng.lng }));
    // Vehicles glide between updates, except while zooming, when they must stick to the map.
    const glide = (on) => () => box.current?.classList.toggle('glide', on);
    instance.on('zoomstart', glide(false));
    instance.on('zoomend', () => requestAnimationFrame(glide(true)));
    glide(true)();
    // A map inside a dialog starts with no size, so frame it again once it has one.
    let hidden = !box.current.clientWidth;
    const resize = new ResizeObserver(() => {
      instance.invalidateSize();
      if (hidden && box.current?.clientWidth) { hidden = false; frame.current?.(); }
    });
    resize.observe(box.current);
    map.current = instance;
    layers.current = { cars: new Map() };
    return () => { resize.disconnect(); instance.remove(); map.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const own = layers.current;
    [['pickup', pickup, 'dot'], ['dropoff', dropoff, 'square']].forEach(([key, point, kind]) => {
      own[key]?.remove();
      own[key] = point?.lat != null
        ? L.marker([point.lat, point.lon], { icon: pointIcon(kind, point.name || ''), interactive: false }).addTo(map.current)
        : null;
    });
  }, [pickup?.lat, pickup?.lon, pickup?.name, dropoff?.lat, dropoff?.lon, dropoff?.name]);

  useEffect(() => {
    layers.current.route?.remove();
    layers.current.route = route?.length > 1
      ? L.layerGroup([
        L.polyline(route, { color: '#fff', weight: 9, interactive: false }),
        L.polyline(route, { color: '#1d4fa8', weight: 5, interactive: false }),
      ]).addTo(map.current)
      : null;
  }, [route]);

  useEffect(() => {
    const { cars } = layers.current;
    const seen = new Set();
    vehicles.forEach((v) => {
      if (v.lat == null) return;
      seen.add(v.id);
      const look = `${v.type}${v.mine}${v.off}${v.busy}`;
      let car = cars.get(v.id);
      if (!car) {
        car = L.marker([v.lat, v.lon], { icon: vehicleIcon(v), zIndexOffset: v.mine ? 1000 : 0, title: v.title || '', keyboard: false }).addTo(map.current);
        cars.set(v.id, car);
      } else {
        car.setLatLng([v.lat, v.lon]);
        if (car.look !== look) car.setIcon(vehicleIcon(v));
      }
      car.look = look;
    });
    cars.forEach((car, id) => { if (!seen.has(id)) { car.remove(); cars.delete(id); } });
  }, [vehicles]);

  frame.current = () => {
    const points = [
      ...(route?.length > 1 ? route : []),
      ...[pickup, dropoff, ...vehicles.filter((v) => v.mine)].filter((p) => p?.lat != null).map((p) => [p.lat, p.lon]),
    ];
    if (points.length > 1) map.current.fitBounds(points, { padding: [padding, padding], maxZoom: 16 });
    else map.current.setView(points[0] || [center.lat, center.lon], points.length ? 15 : 14);
  };
  useEffect(() => { frame.current(); }, [fitKey, center.lat, center.lon]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div role="region" aria-label={label} className={`relative isolate ${className}`}>
      <div ref={box} className={`h-full w-full ${picking ? '!cursor-crosshair' : ''}`} />
    </div>
  );
}
