import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarBlankIcon, InfoIcon, LightningIcon, PowerIcon, WarningIcon } from '../components/icons';
import { units } from '../components/Energy';
import MapView from '../components/MapView';
import Vehicle from '../components/Vehicle';
import { Stops, TripActions, rideTopic } from '../components/TripBits';
import { Modal, TopBar } from '../components/ui';
import { api } from '../lib/api';
import { useApp } from '../lib/app';
import { DODOMA, PAYMENTS, VEHICLES, along, money } from '../lib/format';
import { useLive } from '../lib/live';

const LEG_SECONDS = 40;
const OFFER_SECONDS = 30;

/** Reports the driver's position: real GPS, or (demo only) a drive along the route. */
function usePosition({ active, simulate, ride, path, initial, onProblem }) {
  const [position, setPosition] = useState(initial);
  const last = useRef(0);
  const send = useCallback((lat, lon, heading = 0, speed = null) => {
    setPosition({ lat, lon });
    api.post('/driver/location/', { lat, lon, heading, speed_kmh: speed == null ? null : Math.min(200, Math.max(0, speed * 3.6)) }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!active || simulate || !navigator.geolocation) return undefined;
    const watch = navigator.geolocation.watchPosition(({ coords }) => {
      if (Date.now() - last.current < 2500) return;
      last.current = Date.now();
      send(coords.latitude, coords.longitude, coords.heading || 0, coords.speed);
    }, onProblem, { enableHighAccuracy: true, maximumAge: 3000 });
    return () => navigator.geolocation.clearWatch(watch);
  }, [active, simulate, send, onProblem]);

  useEffect(() => {
    if (active && simulate && !ride) send(initial.lat, initial.lon);
  }, [active, simulate, Boolean(ride)]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!active || !simulate || !path || !['accepted', 'in_progress'].includes(ride?.status)) return undefined;
    const started = Date.now();
    const timer = setInterval(() => {
      const share = Math.min(1, (Date.now() - started) / 1000 / LEG_SECONDS);
      send(...along(path, share));
      if (share === 1) clearInterval(timer);
    }, 2000);
    return () => clearInterval(timer);
  }, [active, simulate, path, ride?.status, send]);

  return position;
}

export default function Drive() {
  const { t, say, user, demo, refreshUser } = useApp();
  const me = user.driver;
  const [online, setOnline] = useState(me.is_online);
  const [simulate, setSimulate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [path, setPath] = useState(null);
  const [finished, setFinished] = useState(null);
  const start = useMemo(() => (me.lat != null ? { lat: me.lat, lon: me.lon } : DODOMA), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSimulate(demo); }, [demo]);

  const [topic, setTopic] = useState();
  const { data: active, refresh, setData } = useLive(online ? () => api.get('/rides/active/') : null, { topic, every: 4000 });
  const ride = online ? active?.ride : null;
  useEffect(() => { setTopic(rideTopic(ride)); }, [ride?.share_token]); // eslint-disable-line react-hooks/exhaustive-deps
  const free = online && active && !ride && !finished;
  const { data: board, refresh: refreshOffers } = useLive(free ? () => api.get('/driver/offers/') : null, { topic: 'twendego/ride/request', every: 4000 });
  const offer = free ? board?.offers[0] : null;

  const gpsProblem = useCallback(() => say(t('Turn on location so customers can find you.', 'Washa location ili wateja wakupate.'), 'error'), [say, t]);
  const position = usePosition({ active: online, simulate, ride, path, initial: start, onProblem: gpsProblem });

  // Directions for the current leg: to the pickup first, then the booked route.
  useEffect(() => {
    setPath(null);
    if (!ride) return undefined;
    if (ride.status === 'in_progress') { setPath(ride.route); return undefined; }
    if (ride.status !== 'accepted') return undefined;
    let live = true;
    api.get('/directions/', { from_lat: position.lat, from_lon: position.lon, to_lat: ride.pickup.lat, to_lon: ride.pickup.lon })
      .then((r) => live && setPath(r.route)).catch(() => {});
    return () => { live = false; };
  }, [ride?.id, ride?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const wasRiding = useRef(null);
  useEffect(() => {
    if (!active) return;
    if (wasRiding.current && !active.ride) say(t('The customer cancelled this ride.', 'Mteja ameghairi safari hii.'));
    wasRiding.current = active.ride;
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (work) => {
    setBusy(true);
    try { return await work(); } catch (error) { say(error.message, 'error'); refresh(); refreshOffers(); return null; } finally { setBusy(false); }
  };
  const toggle = () => act(async () => {
    const r = await api.post('/driver/online/', { online: !online });
    setOnline(r.is_online);
    refreshUser();
  });
  const step = (name, body) => act(async () => {
    const r = await api.post(`/rides/${ride.id}/${name}/`, body);
    if (name === 'complete') {
      wasRiding.current = null;
      setData({ ride: null });
      setFinished(r.ride);
      refreshUser();
    } else setData(r);
    return r;
  });
  const accept = (id) => act(async () => { const r = await api.post(`/rides/${id}/accept/`); setData(r); });
  const decline = useCallback(async (id) => { await api.post(`/rides/${id}/decline/`).catch(() => {}); refreshOffers(); }, [refreshOffers]);
  const drop = () => act(async () => {
    await api.post(`/rides/${ride.id}/cancel/`);
    wasRiding.current = null;
    setData({ ride: null });
  });

  const vehicles = useMemo(() => [{ id: 'me', type: me.vehicle_type, mine: true, ...position }], [position, me.vehicle_type]);
  const shown = ride || offer;

  return (
    <div className="screen">
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <main className={`sheet md:max-h-none ${offer ? 'max-h-[80%]' : 'max-h-[68%]'}`}>
          {finished ? (
            <Finished ride={finished} onNext={() => setFinished(null)} />
          ) : ride ? (
            <Trip key={ride.id} ride={ride} busy={busy} step={step} onDrop={drop} />
          ) : offer ? (
            <Offer key={offer.id} offer={offer} busy={busy} onAccept={accept} onDecline={decline} waiting={board.offers.length - 1} />
          ) : (
            <div>
              <h1 className="title flex items-center gap-3"><PowerIcon size={32} weight={online ? 'fill' : 'bold'} className={`shrink-0 ${online ? 'text-ok' : 'text-mute'}`} aria-hidden="true" />{online ? t('You are online', 'Uko hewani') : t('You are offline', 'Hauko hewani')}</h1>
              {!me.is_verified ? (
                <p className="notice mt-3"><InfoIcon className="shrink-0" aria-hidden="true" />{t('We are checking your details. You can go online once your account is approved.', 'Tunahakiki taarifa zako. Utaweza kuingia hewani akaunti ikikubaliwa.')}</p>
              ) : (
                <p className="mt-2 text-mute">{online ? t('Ride requests near you will appear here.', 'Maombi ya safari yaliyo karibu yataonekana hapa.') : t('Go online to receive ride requests.', 'Ingia hewani upokee maombi ya safari.')}</p>
              )}
              {online && <div className="searching mt-5 overflow-hidden rounded" />}
              <button type="button" onClick={toggle} disabled={busy || !me.is_verified} className={`mt-6 min-h-[56px] w-full text-lg ${online ? 'btn-quiet' : 'btn-main'}`}>{online ? t('Go offline', 'Toka hewani') : t('Go online', 'Ingia hewani')}</button>
              <div className="mt-6 flex items-center gap-4 border-t border-line pt-5">
                <Vehicle type={me.vehicle_type} className="h-8 w-8" />
                <div><p className="figures text-lg font-extrabold">{me.plate}</p><p className="text-sm text-mute">{me.vehicle_model}</p></div>
              </div>
            </div>
          )}
          {demo && (
            <label className="mt-6 flex min-h-[48px] cursor-pointer items-center gap-3 border-t border-line pt-4 text-sm">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-brand" checked={simulate} onChange={(e) => setSimulate(e.target.checked)} />
              {t('Demo driving: move along the route without GPS', 'Uendeshaji wa mfano: sogea kwenye njia bila GPS')}
            </label>
          )}
        </main>
        <div className="min-h-0 flex-1">
          <MapView className="h-full" label={t('Driving map', 'Ramani ya dereva')} center={start} vehicles={vehicles}
            pickup={shown?.status === 'in_progress' ? null : shown?.pickup} dropoff={shown?.status === 'accepted' ? null : shown?.dropoff}
            route={path} fitKey={`${shown?.id}-${shown?.status}-${Boolean(path)}`} />
        </div>
      </div>
    </div>
  );
}

function Offer({ offer, busy, onAccept, onDecline, waiting }) {
  const { t } = useApp();
  useEffect(() => {
    const timer = setTimeout(() => onDecline(offer.id), OFFER_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [offer.id, onDecline]);
  return (
    <div className="space-y-5">
      <div className="h-1.5 overflow-hidden rounded bg-line"><div className="countdown h-full bg-snow" style={{ '--seconds': `${OFFER_SECONDS}s` }} /></div>
      <div role="alert">
        <p className="font-bold">{t(...VEHICLES[offer.vehicle_type].name)} {t('for', 'kwa')} {offer.customer.name}</p>
        <h1 className="figures text-[48px] font-extrabold leading-tight tracking-tight">{money(offer.fare)}</h1>
        <p className="text-mute">{t(...PAYMENTS[offer.payment_method])}{offer.surge > 1 && `, ${offer.surge}x`}</p>
      </div>
      <dl className="grid grid-cols-2 divide-x divide-line border-y border-line py-3">
        <div className="pr-3"><dt className="text-sm text-mute">{t('To pickup', 'Hadi kwa mteja')}</dt><dd className="figures text-xl font-extrabold">{offer.away_km == null ? t('Unknown', 'Haijulikani') : <>{offer.away_km} km, {offer.away_min} {t('min', 'dk')}</>}</dd></div>
        <div className="pl-4"><dt className="text-sm text-mute">{t('Trip', 'Safari')}</dt><dd className="figures text-xl font-extrabold">{offer.distance_km} km, {offer.duration_min} {t('min', 'dk')}</dd></div>
      </dl>
      <Stops ride={offer} />
      {offer.scheduled_for && <p className="flex items-center gap-2 font-bold"><CalendarBlankIcon size={20} aria-hidden="true" /> {t('Scheduled ride', 'Safari iliyopangwa')}</p>}
      {offer.battery_short && <p className="notice font-bold"><WarningIcon weight="fill" className="shrink-0 text-bad" aria-hidden="true" />{t('Your battery may not last for this trip.', 'Chaji yako huenda isitoshe safari hii.')}</p>}
      {offer.note && <p className="rounded bg-raised px-4 py-3">{offer.note}</p>}
      <div className="sticky -bottom-4 -mx-4 grid grid-cols-[1fr_2fr] gap-2 border-t border-line bg-surface px-4 py-3 md:-bottom-6 md:-mx-6 md:px-6">
        <button type="button" className="btn-quiet min-h-[56px]" disabled={busy} onClick={() => onDecline(offer.id)}>{t('Decline', 'Kataa')}</button>
        <button type="button" className="btn-main min-h-[64px] text-xl" disabled={busy} onClick={() => onAccept(offer.id)}>{t('Accept', 'Kubali')}</button>
      </div>
      {waiting > 0 && <p className="text-center text-sm text-mute">{t(`${waiting} more waiting`, `Mengine ${waiting} yanasubiri`)}</p>}
    </div>
  );
}

function Trip({ ride, busy, step, onDrop }) {
  const { t } = useApp();
  const [pin, setPin] = useState('');
  const [asking, setAsking] = useState(false);
  const [battery, setBattery] = useState('');
  const level = battery === '' ? {} : { battery_percent: Number(battery) };
  const eta = ride.position?.eta_min;
  const heading = {
    accepted: t(`Pick up ${ride.customer.name}`, `Mchukue ${ride.customer.name}`),
    arrived: t(`Ask ${ride.customer.name} for the PIN`, `Muulize ${ride.customer.name} PIN`),
    in_progress: t(`Drive to ${ride.dropoff.name}`, `Nenda ${ride.dropoff.name}`),
  }[ride.status];
  return (
    <div className="space-y-5">
      <div>
        <h1 aria-live="polite" className="title">{heading}</h1>
        {ride.status !== 'arrived' && eta && <p className="mt-1 text-mute">{t(`About ${eta} min away`, `Takriban dakika ${eta}`)}</p>}
      </div>
      {ride.status === 'accepted' && <button type="button" className="btn-main min-h-[56px] w-full text-lg" disabled={busy} onClick={() => step('arrive')}>{t('I have arrived', 'Nimefika')}</button>}
      {ride.status === 'arrived' && (
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await step('start', { pin, ...level })) setBattery(''); else setPin(''); }}>
          {ride.ask_battery && <BatteryInput value={battery} onChange={setBattery} />}
          <div className="flex gap-2">
          <input className="field text-center figures text-2xl font-extrabold tracking-[.3em]" inputMode="numeric" pattern="\d{4}" maxLength={4} required autoFocus autoComplete="off" aria-label={t('Customer PIN', 'PIN ya mteja')} placeholder="0000" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
          <button className="btn-main min-h-[56px] shrink-0" disabled={busy || pin.length < 4}>{t('Start trip', 'Anza safari')}</button>
          </div>
        </form>
      )}
      {ride.status === 'in_progress' && (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); step('complete', level); }}>
          {ride.ask_battery && <BatteryInput value={battery} onChange={setBattery} />}
          <button className="btn-main min-h-[56px] w-full text-lg" disabled={busy}>{t('Complete trip', 'Maliza safari')}</button>
        </form>
      )}
      <TripActions ride={ride} other={ride.customer} />
      {ride.recipient && <p className="rounded bg-raised px-4 py-3">{t('Deliver to', 'Mpelekee')} <b>{ride.recipient.name}</b>, <a className="link" href={`tel:${ride.recipient.phone}`}>{ride.recipient.phone}</a></p>}
      {ride.note && <p className="rounded bg-raised px-4 py-3">{ride.note}</p>}
      <div className="border-t border-line pt-5"><Stops ride={ride} /></div>
      <div className="flex items-baseline justify-between border-t border-line pt-4"><span>{t(...PAYMENTS[ride.payment_method])}</span><b className="figures text-lg">{money(ride.fare)}</b></div>
      {ride.status !== 'in_progress' && <button type="button" className="btn-quiet w-full !text-bad" onClick={() => setAsking(true)}>{t('Cancel ride', 'Ghairi safari')}</button>}
      <Modal open={asking} onClose={() => setAsking(false)} title={t('Cancel this ride?', 'Ughairi safari hii?')}>
        <p className="mb-5 text-mute">{t('We will look for another driver for this customer.', 'Tutamtafutia mteja huyu dereva mwingine.')}</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn-quiet" onClick={() => setAsking(false)}>{t('Keep ride', 'Endelea na safari')}</button>
          <button type="button" className="btn-danger" onClick={onDrop}>{t('Cancel ride', 'Ghairi safari')}</button>
        </div>
      </Modal>
    </div>
  );
}

function BatteryInput({ value, onChange }) {
  const { t } = useApp();
  return (
    <label className="flex items-center justify-between gap-4">
      <span className="flex items-center gap-2 font-bold"><LightningIcon size={20} weight="fill" className="text-brand" aria-hidden="true" />{t('Battery now (%)', 'Chaji sasa (%)')}</span>
      <input className="field figures !w-28 text-center text-xl font-extrabold" type="number" inputMode="numeric" min="0" max="100" step="any" placeholder="–" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Finished({ ride, onNext }) {
  const { t } = useApp();
  return (
    <div>
      <h1 className="title">{t('Trip complete', 'Safari imekamilika')}</h1>
      <p className="mt-5 text-mute">{t('You earned', 'Umepata')}</p>
      <p className="figures text-[48px] font-extrabold leading-tight tracking-tight">{money(ride.driver_earnings)}</p>
      {ride.payment_method === 'cash' && <p className="mt-5 rounded bg-raised px-4 py-4 text-lg">{t('Collect in cash:', 'Pokea taslimu:')} <b>{money(ride.fare)}</b></p>}
      {ride.energy && (
        <p className="mt-5 flex items-center gap-2"><LightningIcon size={20} weight="fill" className="shrink-0 text-brand" aria-hidden="true" />
          <span>{t('Electricity used:', 'Umeme uliotumika:')} <b className="figures">{units(ride.energy.kwh)}</b>, {money(ride.energy.cost)}{ride.energy.source === 'estimate' && ` (${t('estimate', 'makadirio')})`}</span></p>
      )}
      <button type="button" className="btn-main mt-6 min-h-[56px] w-full" onClick={onNext}>{t('Find next ride', 'Tafuta safari nyingine')}</button>
    </div>
  );
}
