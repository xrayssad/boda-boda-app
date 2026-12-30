import { useEffect, useId, useRef, useState } from 'react';
import { BriefcaseIcon, HouseIcon, MapPinIcon, NavigationArrowIcon, StarIcon } from './icons';
import { api } from '../lib/api';
import { useApp } from '../lib/app';
import { DODOMA, locate } from '../lib/format';

// Without GPS (a laptop, often behind a VPN) the browser guesses, sometimes from another city.
const GOOD_FIX_M = 500;

const SAVED_ICON = { Home: HouseIcon, Work: BriefcaseIcon };

/** Type-ahead place search. `value` is a chosen {name, lat, lon} or null. */
export default function PlaceInput({ label, placeholder, value, onChange, kind, near = DODOMA, saved = [], withGps, autoLocate, autoFocus }) {
  const { t, say } = useApp();
  const id = useId();
  const [text, setText] = useState(value?.name || '');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState([]);
  const [cursor, setCursor] = useState(-1);
  const [locating, setLocating] = useState(false);
  const typed = useRef(false);
  const latest = useRef(value);
  latest.current = value;

  // A new place replaces the text; losing the place because of typing must not.
  useEffect(() => {
    if (value) { setText(value.name); typed.current = false; } else if (!typed.current) setText('');
  }, [value]);

  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    const query = { q: typed.current ? text : '', lat: near.lat, lon: near.lon };
    const read = (extra) => api.get('/search-locations/', { ...query, ...extra })
      .then((r) => live && setResults(r.locations)).catch(() => {});
    // Known places show at once; the wider map search follows when typing pauses.
    const first = read({ quick: 1 });
    const timer = typed.current && setTimeout(() => first.then(() => live && read()), 400);
    return () => { live = false; clearTimeout(timer); };
  }, [text, open, near.lat, near.lon]);

  const options = [
    ...(withGps && !(typed.current && text) ? [{ gps: true, title: t('My current location', 'Mahali nilipo sasa'), address: t('Uses the GPS on this device', 'Inatumia GPS ya kifaa hiki'), icon: NavigationArrowIcon }] : []),
    ...(typed.current && text ? [] : saved.map((p) => ({ ...p, title: p.label === 'Home' ? t('Home', 'Nyumbani') : p.label === 'Work' ? t('Work', 'Kazini') : p.label, address: p.name, icon: SAVED_ICON[p.label] || StarIcon }))),
    ...results.map((p) => ({ ...p, title: p.name, icon: MapPinIcon })),
  ];

  const choose = (place) => {
    if (place.gps) { useGps(); return; }
    onChange({ name: place.name, lat: place.lat, lon: place.lon });
    setText(place.name);
    setOpen(false);
    setCursor(-1);
  };

  // Quiet mode runs when the screen opens: it never interrupts or replaces what the customer enters.
  const useGps = async (quiet = false) => {
    setLocating(true);
    if (!quiet) setOpen(false);
    try {
      const { accuracy, ...here } = await locate();
      if (accuracy > GOOD_FIX_M) {
        if (!quiet) say(t('Your location is not exact on this device. Type the place or choose it on the map.', 'Kifaa hiki hakijui ulipo kwa uhakika. Andika sehemu au ichague kwenye ramani.'), 'error');
        return;
      }
      const { location } = await api.get('/reverse-location/', here);
      if (quiet && (latest.current || typed.current)) return;
      choose(location);
    } catch {
      if (!quiet) say(t('Could not get your location. Allow location access, or type the place.', 'Imeshindikana kupata ulipo. Ruhusu location, au andika sehemu.'), 'error');
    } finally {
      setLocating(false);
    }
  };

  useEffect(() => { if (autoLocate && !value) useGps(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setCursor((c) => Math.max(0, Math.min(options.length - 1, c + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      if (options[Math.max(cursor, 0)]) choose(options[Math.max(cursor, 0)]);
    } else if (e.key === 'Escape') setOpen(false);
  };

  return (
    <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); if (value) setText(value.name); } }}>
      <label htmlFor={id} className="sr-only">{label}</label>
      <span aria-hidden="true" className={`absolute left-4 top-1/2 z-20 -translate-y-1/2 ${kind === 'pickup' ? 'stop-dot' : 'stop-square'}`} />
      <input id={id} className={`field pl-11 ${withGps ? 'pr-12' : ''}`} placeholder={locating ? t('Finding you…', 'Tunatafuta ulipo…') : placeholder}
        value={text} autoComplete="off" autoFocus={autoFocus}
        role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={cursor >= 0 ? `${id}-${cursor}` : undefined}
        onFocus={(e) => { e.target.select(); setOpen(true); }}
        onChange={(e) => { typed.current = true; setText(e.target.value); setOpen(true); setCursor(-1); if (value) onChange(null); }}
        onKeyDown={onKeyDown} />
      {withGps && (
        <button type="button" onClick={() => useGps()} disabled={locating} aria-label={t('Use my current location', 'Tumia mahali nilipo')} title={t('Use my current location', 'Tumia mahali nilipo')}
          className={`absolute right-0 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded hover:bg-line ${locating ? 'pulse' : ''}`}>
          <NavigationArrowIcon />
        </button>
      )}
      {open && options.length > 0 && (
        <ul id={`${id}-list`} role="listbox" aria-label={label} className="absolute inset-x-0 top-full z-[1100] mt-1 max-h-80 overflow-y-auto rounded border border-line bg-raised">
          {options.map((place, i) => (
            <li key={`${place.title}-${place.lat}-${i}`} id={`${id}-${i}`} role="option" aria-selected={i === cursor}
              onMouseDown={(e) => e.preventDefault()} onClick={() => choose(place)} onMouseEnter={() => setCursor(i)}
              className={`flex cursor-pointer items-center gap-4 px-4 py-2.5 ${i === cursor ? 'bg-line' : ''}`}>
              <place.icon className="shrink-0 text-mute" aria-hidden="true" />
              <span className="min-w-0"><span className="block truncate font-bold">{place.title}</span><span className="block truncate text-sm text-mute">{place.address}</span></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
