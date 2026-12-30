import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowsDownUpIcon, BriefcaseIcon, CalendarBlankIcon, HouseIcon, LightningIcon, MapPinIcon, StarIcon, TagIcon } from '../components/icons';
import MapView from '../components/MapView';
import PlaceInput from '../components/PlaceInput';
import Vehicle from '../components/Vehicle';
import { Stops, TripActions, rideTopic } from '../components/TripBits';
import { Field, Modal, Rating, TopBar } from '../components/ui';
import { api } from '../lib/api';
import { useApp } from '../lib/app';
import { DODOMA, PAYMENTS, STATUS, VEHICLES, money, when } from '../lib/format';
import { useLive } from '../lib/live';
import { takePlan } from '../lib/plan';

const SAVED_ICON = { Home: HouseIcon, Work: BriefcaseIcon };

export default function Ride() {
  const { t } = useApp();
  const [plan] = useState(takePlan);
  const [pickup, setPickup] = useState(plan.pickup || null);
  const [dropoff, setDropoff] = useState(plan.dropoff || null);
  const [quote, setQuote] = useState(null);
  const [nearby, setNearby] = useState([]);
  const [picking, setPicking] = useState(null); // 'pickup' | 'dropoff' while choosing on the map
  const [current, setCurrent] = useState(null); // {id, topic} of the ride on screen

  // Follow one ride through to its rating; otherwise ask whether one is running.
  const load = useCallback(async () => {
    const { ride } = await api.get(current ? `/rides/${current.id}/` : '/rides/active/');
    return ride;
  }, [current]);
  const { data: ride, setData: setRide, refresh } = useLive(load, { topic: current?.topic, every: current ? 3000 : 8000 });
  useEffect(() => {
    if (ride && ride.id !== current?.id) setCurrent({ id: ride.id, topic: rideTopic(ride) });
  }, [ride, current]);

  const spot = ride?.pickup || pickup || DODOMA;
  useEffect(() => {
    if (ride && ride.status !== 'pending') { setNearby([]); return undefined; }
    const read = () => api.get('/nearby-drivers/', { lat: spot.lat, lon: spot.lon })
      .then((r) => setNearby(r.drivers.map((d, i) => ({ ...d, id: `near-${i}`, type: d.vehicle_type })))).catch(() => {});
    read();
    const timer = setInterval(read, 8000);
    return () => clearInterval(timer);
  }, [spot.lat, spot.lon, ride?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickOnMap = async (point) => {
    if (!picking) return;
    const side = picking;
    setPicking(null);
    const place = await api.get('/reverse-location/', point).then((r) => r.location)
      .catch(() => ({ ...point, name: `${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}` }));
    (side === 'pickup' ? setPickup : setDropoff)(place);
  };

  const done = () => {
    setCurrent(null);
    setRide(null);
    setPickup(null);
    setDropoff(null);
    setQuote(null);
  };

  const vehicles = useMemo(() => {
    if (ride?.position) return [{ ...ride.position, id: 'driver', type: ride.driver.vehicle_type, mine: true }];
    return nearby;
  }, [ride?.position, ride?.driver?.vehicle_type, nearby]);

  return (
    <div className="screen">
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <main className="sheet max-h-[72%] max-md:[@media(max-height:699px)]:max-h-[80%] md:max-h-none">
          {ride
            ? <LiveRide key={ride.id} ride={ride} onChange={refresh} onDone={done} />
            : <Planner {...{ plan, pickup, setPickup, dropoff, setDropoff, quote, setQuote, nearby, picking, setPicking }} onBooked={setRide} />}
        </main>
        <div className="relative min-h-0 flex-1">
          <MapView className="h-full" padding={44} label={t('Trip map', 'Ramani ya safari')}
            pickup={ride?.pickup || pickup} dropoff={ride?.dropoff || dropoff} route={ride ? ride.route : quote?.route}
            vehicles={vehicles} center={pickup || DODOMA} onPick={pickOnMap} picking={picking}
            fitKey={`${ride?.id}-${ride?.status}-${pickup?.lat}-${dropoff?.lat}-${quote?.quote_id}`} />
          {picking && <p className="absolute left-1/2 top-4 z-10 w-max max-w-[90%] -translate-x-1/2 rounded border border-line bg-surface px-4 py-3 font-bold">{t('Tap the map to choose the place', 'Gusa ramani kuchagua sehemu')}</p>}
        </div>
      </div>
    </div>
  );
}

function Planner({ plan, pickup, setPickup, dropoff, setDropoff, quote, setQuote, nearby, picking, setPicking, onBooked }) {
  const { t, say, user, refreshUser } = useApp();
  const [saved, setSaved] = useState([]);
  const [vehicle, setVehicle] = useState(plan.vehicle || 'boda');
  const [payment, setPayment] = useState('cash');
  const [promoText, setPromoText] = useState('');
  const [promo, setPromo] = useState(null);
  const [later, setLater] = useState('');
  const [extra, setExtra] = useState({ note: '', recipient_name: '', recipient_phone: '' });
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.get('/places/').then((r) => setSaved(r.places)).catch(() => {}); refreshUser().catch(() => {}); }, [refreshUser]);

  // A quote is good for 10 minutes; ask again a little before that.
  useEffect(() => {
    setQuote(null);
    if (!pickup || !dropoff) return undefined;
    let live = true;
    const ask = () => api.post('/estimate/', { pickup: { name: pickup.name, lat: pickup.lat, lon: pickup.lon }, dropoff: { name: dropoff.name, lat: dropoff.lat, lon: dropoff.lon } })
      .then((q) => live && setQuote(q)).catch((e) => live && say(e.message, 'error'));
    ask();
    const timer = setInterval(ask, 8 * 60 * 1000);
    return () => { live = false; clearInterval(timer); };
  }, [pickup, dropoff, say, setQuote]);

  const off = (fare) => (promo ? Math.min(Math.round((fare * promo.percent) / 10000) * 100, promo.max_discount, fare) : 0);
  const chosen = quote?.options.find((o) => o.vehicle_type === vehicle);
  const serves = (type) => (type === 'parcel' ? 'boda' : type);
  const eta = (type) => nearby.find((d) => d.vehicle_type === serves(type))?.eta_min;

  const book = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { ride } = await api.post('/request-ride/', {
        quote_id: quote.quote_id, vehicle_type: vehicle, payment_method: payment, promo_code: promo?.code || '',
        scheduled_for: later ? new Date(later).toISOString() : null, ...extra,
      });
      if (later) {
        say(t(`Booked for ${when(ride.scheduled_for)}`, `Imepangwa ${when(ride.scheduled_for)}`));
        setDropoff(null); setLater(''); setPromo(null);
      } else onBooked(ride);
    } catch (error) { say(error.message, 'error'); } finally { setBusy(false); }
  };

  const applyPromo = async (e) => {
    e.preventDefault();
    try { setPromo(await api.get('/promo/', { code: promoText })); setModal(null); } catch (error) { say(error.message, 'error'); }
  };

  const minTime = () => {
    const d = new Date(Date.now() + 25 * 60000);
    return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };
  const chip = 'flex min-h-[48px] shrink-0 items-center gap-1.5 rounded px-1.5 text-sm font-bold hover:bg-raised sm:gap-2 sm:px-2';

  return (
    <form onSubmit={book}>
      <h1 className={`title mb-4 ${pickup && dropoff ? 'max-md:sr-only' : ''}`}>{t('Get a ride', 'Agiza usafiri')}</h1>
      <div className="route-fields">
        <PlaceInput kind="pickup" label={t('Pickup location', 'Unapoanzia')} placeholder={t('Pickup location', 'Unapoanzia')} value={pickup} onChange={setPickup} saved={saved} withGps autoLocate />
        <PlaceInput kind="dropoff" label={t('Where to?', 'Unaenda wapi?')} placeholder={t('Where to?', 'Unaenda wapi?')} value={dropoff} onChange={setDropoff} saved={saved} near={pickup || DODOMA} />
        <span aria-hidden="true" className="route-line" />
      </div>
      <div className="-mx-4 mt-1 flex overflow-x-auto px-2.5 sm:gap-2 md:-mx-2 md:flex-wrap md:px-0">
        <button type="button" className={chip} onClick={() => { setPickup(dropoff); setDropoff(pickup); }}><ArrowsDownUpIcon size={20} />{t('Swap', 'Badili')}</button>
        <button type="button" className={chip} aria-pressed={Boolean(picking)} onClick={() => setPicking(picking ? null : pickup ? 'dropoff' : 'pickup')}><MapPinIcon size={20} weight={picking ? 'fill' : 'bold'} className={picking ? 'text-brand' : ''} />{t('Choose on map', 'Chagua kwenye ramani')}</button>
        <button type="button" className={chip} onClick={() => setModal('later')}><CalendarBlankIcon size={20} weight={later ? 'fill' : 'bold'} className={later ? 'text-brand' : ''} />{later ? when(later) : t('Pick up now', 'Nichukue sasa')}</button>
      </div>

      {!pickup || !dropoff ? (
        saved.length > 0 && (
          <ul className="mt-2 divide-y divide-line border-t border-line">
            {saved.map((p) => { const Icon = SAVED_ICON[p.label] || StarIcon; return (
              <li key={p.id}><button type="button" className="flex w-full items-center min-h-[64px] gap-4 rounded py-2 pl-2 text-left hover:bg-raised" onClick={() => (pickup ? setDropoff(p) : setPickup(p))}>
                <Icon className="shrink-0 text-mute" aria-hidden="true" />
                <span className="min-w-0"><span className="block font-bold">{p.label === 'Home' ? t('Home', 'Nyumbani') : p.label === 'Work' ? t('Work', 'Kazini') : p.label}</span><span className="block truncate text-sm text-mute">{p.name}</span></span>
              </button></li>
            ); })}
          </ul>
        )
      ) : !quote ? (
        <div className="searching mt-6 overflow-hidden rounded" role="status"><span className="sr-only">{t('Checking prices', 'Tunaangalia bei')}</span></div>
      ) : (
        <>
          <div className="mb-1 mt-2 flex items-center justify-between">
            <h2 className="text-lg font-extrabold">{t('Choose a ride', 'Chagua usafiri')}</h2>
            <span className="figures text-sm text-mute">{quote.distance_km} km, {quote.duration_min} {t('min', 'dk')}</span>
          </div>
          {quote.surge > 1 && <p className="notice mb-2 text-sm"><LightningIcon size={20} weight="fill" className="shrink-0" aria-hidden="true" />{t(`Prices are ${quote.surge}x right now because demand is high.`, `Bei ni ${quote.surge}x kwa sasa kwa sababu mahitaji ni mengi.`)}</p>}
          {quote.estimated && <p className="mb-3 text-sm text-mute">{t('The route service is offline, so distance is an estimate.', 'Huduma ya njia haipatikani, umbali ni makadirio.')}</p>}
          <fieldset className="-mx-2">
            <legend className="sr-only">{t('Ride type', 'Aina ya usafiri')}</legend>
            {quote.options.map((o) => (
              <label key={o.vehicle_type} className={`flex cursor-pointer items-center min-h-[64px] gap-4 rounded border-2 px-3 py-1.5 has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-snow ${vehicle === o.vehicle_type ? 'border-brand bg-raised' : 'border-transparent hover:bg-raised'}`}>
                <input type="radio" name="vehicle" className="sr-only" checked={vehicle === o.vehicle_type} onChange={() => setVehicle(o.vehicle_type)} />
                <Vehicle type={o.vehicle_type} className={`h-8 w-8 shrink-0 ${vehicle === o.vehicle_type ? 'text-brand' : ''}`} weight={vehicle === o.vehicle_type ? 'fill' : 'bold'} />
                <span className="min-w-0 flex-1">
                  <span className="figures block text-base font-extrabold">{t(...VEHICLES[o.vehicle_type].name)} {eta(o.vehicle_type) && <span className="ml-1 text-sm font-bold">{eta(o.vehicle_type)} {t('min away', 'dk')}</span>}</span>
                  <span className="block truncate text-sm text-mute">{t(...VEHICLES[o.vehicle_type].hint)}</span>
                </span>
                <span className="figures shrink-0 text-right"><span className="block text-lg font-extrabold">{money(o.fare - off(o.fare))}</span>{off(o.fare) > 0 && <s className="text-sm text-mute">{money(o.fare)}</s>}</span>
              </label>
            ))}
          </fieldset>
          <div className="mt-4 space-y-3 border-t border-line pt-4">
            {vehicle === 'parcel' && (
              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-1">
                <Field label={t('Recipient name', 'Jina la mpokeaji')} required value={extra.recipient_name} onChange={(e) => setExtra({ ...extra, recipient_name: e.target.value })} />
                <Field label={t('Recipient phone', 'Simu ya mpokeaji')} required type="tel" placeholder="0712 345 678" value={extra.recipient_phone} onChange={(e) => setExtra({ ...extra, recipient_phone: e.target.value })} />
              </div>
            )}
            <input className="field" maxLength={200} aria-label={t('Note for the driver', 'Ujumbe kwa dereva')} placeholder={t('Note for the driver (optional)', 'Ujumbe kwa dereva (si lazima)')} value={extra.note} onChange={(e) => setExtra({ ...extra, note: e.target.value })} />
          </div>
          {/* Short phones keep only the main button pinned, so the ride rows stay in view. */}
          <div className="-mx-4 mt-3 flex gap-2 bg-surface px-4 pt-3 md:-mx-6 md:px-6 [@media(min-height:700px)]:sticky [@media(min-height:700px)]:bottom-[64px] [@media(min-height:700px)]:border-t [@media(min-height:700px)]:border-line">
            <select className="field flex-1" aria-label={t('Payment method', 'Njia ya malipo')} value={payment} onChange={(e) => setPayment(e.target.value)}>
              {Object.entries(PAYMENTS).map(([key, name]) => <option key={key} value={key}>{t(...name)}{key === 'wallet' ? ` (${money(user.balance)})` : ''}</option>)}
            </select>
            <button type="button" className="btn-quiet" onClick={() => (promo ? setPromo(null) : setModal('promo'))}><TagIcon size={20} weight={promo ? 'fill' : 'bold'} />{promo ? `${promo.code} ×` : t('Promo', 'Punguzo')}</button>
          </div>
          <div className="sticky -bottom-4 -mx-4 -mb-4 bg-surface px-4 pb-4 pt-2 md:-bottom-6 md:-mx-6 md:-mb-6 md:px-6 md:pb-6">
            <button className="btn-main min-h-[56px] w-full text-lg" disabled={busy || !chosen}>
              {later ? t('Schedule', 'Panga') : t('Request', 'Agiza')} {t(...VEHICLES[vehicle].name)}
            </button>
          </div>
        </>
      )}

      <Modal open={modal === 'later'} onClose={() => setModal(null)} title={t('When do you want to leave?', 'Unataka kuondoka lini?')}>
        <Field label={t('Pickup time', 'Muda wa kuchukuliwa')} type="datetime-local" min={minTime()} value={later} onChange={(e) => setLater(e.target.value)} hint={t('From 25 minutes to 30 days ahead. We look for a driver 15 minutes before.', 'Kuanzia dakika 25 hadi siku 30 mbele. Tunatafuta dereva dakika 15 kabla.')} />
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button type="button" className="btn-quiet" onClick={() => { setLater(''); setModal(null); }}>{t('Pick up now', 'Nichukue sasa')}</button>
          <button type="button" className="btn-solid" disabled={!later} onClick={() => setModal(null)}>{t('Set time', 'Weka muda')}</button>
        </div>
      </Modal>
      <Modal open={modal === 'promo'} onClose={() => setModal(null)} title={t('Add a promo code', 'Weka kodi ya punguzo')}>
        <Field label={t('Promo code', 'Kodi ya punguzo')} value={promoText} autoCapitalize="characters" onChange={(e) => setPromoText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && applyPromo(e)} />
        <button type="button" className="btn-solid mt-4 w-full" disabled={!promoText.trim()} onClick={applyPromo}>{t('Apply code', 'Tumia kodi')}</button>
      </Modal>
    </form>
  );
}

function LiveRide({ ride, onChange, onDone }) {
  const { t, say } = useApp();
  const [asking, setAsking] = useState(false);
  const { status, position, driver } = ride;

  const cancel = async () => {
    try { await api.post(`/rides/${ride.id}/cancel/`); setAsking(false); onChange(); } catch (error) { say(error.message, 'error'); }
  };

  if (status === 'completed') return <RateRide ride={ride} onDone={onDone} />;
  if (status === 'cancelled') {
    return (
      <>
        <h1 className="title">{t('Ride cancelled', 'Safari imeghairiwa')}</h1>
        <p className="mb-6 mt-2 text-mute">{t('You were not charged.', 'Hujakatwa pesa yoyote.')}</p>
        <button type="button" className="btn-main w-full" onClick={onDone}>{t('Book another ride', 'Agiza safari nyingine')}</button>
      </>
    );
  }

  const heading = {
    pending: t('Finding you a driver', 'Tunakutafutia dereva'),
    accepted: position ? t(`${driver.name.split(' ')[0]} arrives in ${position.eta_min} min`, `${driver?.name.split(' ')[0]} atafika baada ya dakika ${position.eta_min}`) : t(...STATUS.accepted),
    arrived: t('Your driver is here', 'Dereva wako amefika'),
    in_progress: position ? t(`Arriving in ${position.eta_min} min`, `Utafika baada ya dakika ${position.eta_min}`) : t(...STATUS.in_progress),
  }[status];

  return (
    <div className="space-y-5">
      <div>
        <h1 aria-live="polite" className="title">{heading}</h1>
        {status === 'pending' && (
          <>
            <div className="searching mt-4 overflow-hidden rounded" />
            <p className="mt-3 text-mute">{t('We are asking drivers near your pickup.', 'Tunawauliza madereva walio karibu na unapoanzia.')}</p>
          </>
        )}
      </div>
      {driver && (
        <>
          <div className="flex items-start gap-4 border-t border-line pt-4">
            <Vehicle type={driver.vehicle_type} className="mt-1 h-8 w-8 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-bold">{driver.name}</p>
              <p className="flex flex-wrap items-center gap-x-1.5 text-sm"><Rating value={driver.rating} /> <span className="text-mute">({driver.trips} {t('trips', 'safari')})</span></p>
            </div>
            <div className="text-right"><p className="figures whitespace-nowrap text-2xl font-extrabold leading-7">{driver.plate}</p><p className="text-sm text-mute">{driver.vehicle_model}</p></div>
          </div>
          {ride.pin && (
            <div className="notice items-center justify-between">
              <span className="max-w-[22ch]">{t('Give this PIN to your driver to start', 'Mpe dereva PIN hii ili kuanza safari')}</span>
              <span className="figures text-3xl font-extrabold tracking-[.15em]">{ride.pin}</span>
            </div>
          )}
          <TripActions ride={ride} other={driver} />
        </>
      )}
      <div className="border-t border-line pt-5"><Stops ride={ride} /></div>
      <div className="flex items-baseline justify-between border-t border-line pt-4"><span>{t(...PAYMENTS[ride.payment_method])}</span><b className="figures text-lg">{money(ride.fare)}</b></div>
      {ride.pin && <button type="button" className="btn-quiet w-full !text-bad" onClick={() => setAsking(true)}>{t('Cancel ride', 'Ghairi safari')}</button>}
      <Modal open={asking} onClose={() => setAsking(false)} title={t('Cancel this ride?', 'Ughairi safari hii?')}>
        <p className="mb-5 text-mute">{driver ? t(`${driver.name} is already on the way to you.`, `${driver.name} tayari anakuja kwako.`) : t('We will stop looking for a driver.', 'Tutaacha kutafuta dereva.')}</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn-quiet" onClick={() => setAsking(false)}>{t('Keep ride', 'Endelea na safari')}</button>
          <button type="button" className="btn-danger" onClick={cancel}>{t('Cancel ride', 'Ghairi safari')}</button>
        </div>
      </Modal>
    </div>
  );
}

function RateRide({ ride, onDone }) {
  const { t, say, user, refreshUser } = useApp();
  const [stars, setStars] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [tip, setTip] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => { refreshUser().catch(() => {}); }, [refreshUser]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/rides/${ride.id}/rate/`, { rating: stars, feedback, tip });
      say(t('Thanks for your rating', 'Asante kwa maoni yako'));
      onDone();
    } catch (error) { say(error.message, 'error'); setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="space-y-6">
      <div>
        <h1 className="title">{t('You have arrived', 'Umefika')}</h1>
        <p className="figures mt-2 text-[44px] font-extrabold leading-tight tracking-tight">{money(ride.fare)}</p>
        <p className="mt-1 text-mute">{ride.payment_method === 'cash' ? t('Pay the driver in cash', 'Mlipe dereva pesa taslimu') : t('Paid with', 'Imelipwa kwa')} {ride.payment_method !== 'cash' && t(...PAYMENTS[ride.payment_method])}</p>
      </div>
      <fieldset>
        <legend className="mb-2 text-lg font-bold">{t(`How was your trip with ${ride.driver.name.split(' ')[0]}?`, `Safari na ${ride.driver.name.split(' ')[0]} ilikuwaje?`)}</legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" aria-pressed={stars === n} aria-label={t(`${n} stars`, `Nyota ${n}`)} onClick={() => setStars(n)} className={`grid h-14 w-14 place-items-center rounded ${n <= stars ? 'text-brand' : 'text-mute hover:text-snow'}`}><StarIcon size={36} weight={n <= stars ? 'fill' : 'bold'} aria-hidden="true" /></button>
          ))}
        </div>
      </fieldset>
      <input className="field" maxLength={300} value={feedback} onChange={(e) => setFeedback(e.target.value)} aria-label={t('Comment', 'Maoni')} placeholder={t('Add a comment (optional)', 'Andika maoni (si lazima)')} />
      <fieldset>
        <legend className="mb-2 font-medium">{t('Tip from your wallet', 'Bakshishi kutoka wallet')} <span className="font-normal text-mute">({money(user.balance)})</span></legend>
        <div className="grid grid-cols-4 gap-2">
          {[0, 500, 1000, 2000].map((amount) => (
            <button key={amount} type="button" disabled={amount > user.balance} aria-pressed={tip === amount} onClick={() => setTip(amount)} className={`btn figures !border-2 !px-1 ${tip === amount ? '!border-brand bg-raised' : 'bg-raised enabled:hover:bg-line'}`}>{amount ? amount.toLocaleString() : t('None', 'Hapana')}</button>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-2">
        <button className="btn-main min-h-[56px]" disabled={!stars || busy}>{t('Send rating', 'Tuma maoni')}</button>
        <button type="button" className="btn-quiet" onClick={onDone}>{t('Skip', 'Ruka')}</button>
        <Link to="/activity" className="link flex min-h-[48px] items-center justify-center">{t('View receipt', 'Ona risiti')}</Link>
      </div>
    </form>
  );
}
