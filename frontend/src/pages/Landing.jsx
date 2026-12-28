import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCommentDots, faKey, faShareNodes, faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
import MapView from '../components/MapView';
import PlaceInput from '../components/PlaceInput';
import Vehicle from '../components/Vehicle';
import { LangSwitch, Logo, TopBar } from '../components/ui';
import { api } from '../lib/api';
import { homeFor, useApp } from '../lib/app';
import { DODOMA, VEHICLES, money } from '../lib/format';
import { savePlan } from '../lib/plan';

const SAFETY = [
  [faKey, ['A PIN starts the trip', 'PIN ndiyo huanzisha safari'], ['Your driver needs the 4-digit PIN in your app, so you never leave with the wrong person.', 'Dereva anahitaji PIN ya tarakimu 4 iliyo kwenye app yako, ili usiondoke na mtu asiye sahihi.']],
  [faShareNodes, ['Share your trip', 'Shiriki safari yako'], ['Send a link and family can follow the map live. They need no account.', 'Tuma link, na familia ifuatilie ramani moja kwa moja. Hawahitaji akaunti.']],
  [faTriangleExclamation, ['SOS button', 'Kitufe cha SOS'], ['One tap alerts our operations desk with your location, and 112 is right beside it.', 'Bonyeza mara moja kituo chetu kipate taarifa na mahali ulipo. Namba 112 iko pembeni.']],
  [faCommentDots, ['Chat with your driver', 'Ongea na dereva'], ['Explain exactly where you are standing without leaving the app.', 'Eleza ulipo hasa bila kutoka kwenye app.']],
];

export default function Landing() {
  const { t, user, say } = useApp();
  const navigate = useNavigate();
  const [pickup, setPickup] = useState(null);
  const [dropoff, setDropoff] = useState(null);
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [nearby, setNearby] = useState([]);
  const center = pickup || DODOMA;

  useEffect(() => { setQuote(null); }, [pickup, dropoff]);
  useEffect(() => {
    const load = () => api.get('/nearby-drivers/', { lat: center.lat, lon: center.lon })
      .then((r) => setNearby(r.drivers.map((d, i) => ({ ...d, id: i, type: d.vehicle_type })))).catch(() => {});
    load();
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [center.lat, center.lon]);

  const seePrices = async (e) => {
    e.preventDefault();
    if (!pickup || !dropoff) {
      say(t('Choose a pickup and a destination from the list.', 'Chagua unapoanzia na unapoenda kutoka kwenye orodha.'), 'error');
      return;
    }
    setBusy(true);
    try { setQuote(await api.post('/estimate/', { pickup, dropoff })); } catch (error) { say(error.message, 'error'); } finally { setBusy(false); }
  };

  const goBook = (extra = {}) => {
    savePlan({ pickup, dropoff, ...extra });
    navigate(user ? homeFor(user) : '/login');
  };

  const cars = useMemo(() => (quote ? [] : nearby), [quote, nearby]);

  return (
    <>
      <TopBar />
      <main>
        <section className="mx-auto grid max-w-[1280px] gap-8 px-4 py-8 md:px-8 lg:min-h-[640px] lg:grid-cols-[440px_1fr] lg:gap-14 lg:py-14">
          <div className="self-center">
            <h1 className="text-[44px] font-bold leading-[1.05] tracking-[-0.03em] sm:text-[56px]">
              {t('Go anywhere with TwendeGo', 'Nenda popote na TwendeGo')}
            </h1>
            <p className="mt-4 text-lg text-mute">{t('Request a boda, bajaji or car. See the price before you book.', 'Agiza boda, bajaji au gari. Ona bei kabla ya kuagiza.')}</p>
            <form onSubmit={seePrices} className="mt-7 space-y-2.5">
              <PlaceInput kind="pickup" label={t('Pickup location', 'Unapoanzia')} placeholder={t('Pickup location', 'Unapoanzia')} value={pickup} onChange={setPickup} withGps />
              <PlaceInput kind="dropoff" label={t('Where to?', 'Unaenda wapi?')} placeholder={t('Where to?', 'Unaenda wapi?')} value={dropoff} onChange={setDropoff} near={center} />
              {!quote && <button className="btn-dark !mt-4" disabled={busy}>{busy ? t('Checking prices…', 'Tunaangalia bei…') : t('See prices', 'Ona bei')}</button>}
            </form>
            {quote && (
              <div className="mt-5" aria-live="polite">
                <p className="mb-1 text-mute">{quote.distance_km} km, {t('about', 'takriban')} {quote.duration_min} {t('min', 'dk')}</p>
                <ul className="divide-y divide-line">
                  {quote.options.map((o) => (
                    <li key={o.vehicle_type}>
                      <button type="button" onClick={() => goBook({ vehicle: o.vehicle_type })} className="flex w-full items-center gap-4 py-2.5 text-left hover:bg-fill">
                        <Vehicle type={o.vehicle_type} className="h-8 w-14" />
                        <span className="flex-1 font-semibold">{t(...VEHICLES[o.vehicle_type].name)}</span>
                        <span className="font-semibold">{money(o.fare)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => goBook()} className="btn-dark mt-4">{user ? t('Continue booking', 'Endelea kuagiza') : t('Log in to book', 'Ingia ili uagize')}</button>
              </div>
            )}
          </div>
          <MapView className="h-[380px] overflow-hidden rounded-2xl lg:h-full lg:min-h-[540px]" scrollZoom={false}
            label={t('Map of drivers near you', 'Ramani ya madereva walio karibu')} pickup={pickup} dropoff={dropoff}
            route={quote?.route} vehicles={cars} center={center} fitKey={`${pickup?.lat}${dropoff?.lat}${quote?.quote_id}`} />
        </section>

        <section className="mx-auto max-w-[1280px] px-4 py-14 md:px-8">
          <h2 className="text-4xl font-bold tracking-tight">{t('Pick your ride', 'Chagua usafiri wako')}</h2>
          <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-6">
            {Object.entries(VEHICLES).map(([type, v], i) => (
              <button key={type} type="button" onClick={() => goBook({ vehicle: type })}
                className={`flex min-h-[150px] flex-col justify-between rounded-xl bg-fill p-5 text-left hover:bg-line ${i < 2 ? 'md:col-span-3' : 'md:col-span-2'} ${i === 4 ? 'col-span-2' : ''}`}>
                <Vehicle type={type} className={i < 2 ? 'h-20 w-32 self-end' : 'h-16 w-24 self-end'} />
                <span><span className="block text-xl font-bold">{t(...v.name)}</span><span className="text-mute">{t(...v.hint)}</span></span>
              </button>
            ))}
          </div>
        </section>

        <section className="bg-ink text-white">
          <div className="mx-auto max-w-[1280px] px-4 py-16 md:px-8">
            <h2 className="text-4xl font-bold tracking-tight">{t('Safe from pickup to drop-off', 'Salama tangu mwanzo hadi mwisho')}</h2>
            <dl className="mt-10 grid gap-x-14 gap-y-9 md:grid-cols-2">
              {SAFETY.map(([icon, title, text]) => (
                <div key={title[0]} className="flex gap-5">
                  <FontAwesomeIcon icon={icon} className="mt-1 w-6 text-2xl" />
                  <div><dt className="text-xl font-semibold">{t(...title)}</dt><dd className="mt-1 max-w-[46ch] text-[#c9c9c9]">{t(...text)}</dd></div>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="mx-auto grid max-w-[1280px] items-center gap-10 px-4 py-16 md:grid-cols-2 md:px-8 lg:gap-16">
          <img src="/images/slide2.avif" alt={t('Boda riders in orange vests waiting with their motorcycles', 'Madereva wa boda wenye vizibao vya machungwa wakisubiri na pikipiki zao')} loading="lazy" className="aspect-[4/3] w-full rounded-2xl object-cover" />
          <div>
            <h2 className="text-4xl font-bold tracking-tight">{t('Drive when you want, keep 85% of every fare', 'Endesha ukitaka, baki na 85% ya kila nauli')}</h2>
            <p className="mt-4 max-w-[52ch] text-lg text-mute">{t('See the fare and the distance before you accept. Promo discounts never come out of your pay.', 'Ona nauli na umbali kabla ya kukubali. Punguzo la promo halikatwi kwenye malipo yako.')}</p>
            <div className="mt-6 flex flex-wrap items-center gap-5">
              <Link to="/signup?role=driver" className="btn-dark">{t('Register as a driver', 'Jisajili kama dereva')}</Link>
              <Link to="/login" className="link">{t('Already driving? Log in', 'Tayari ni dereva? Ingia')}</Link>
            </div>
          </div>
        </section>
      </main>
      <footer className="bg-ink text-white">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-6 px-4 py-10 md:px-8">
          <div><Logo /><p className="mt-3 text-[#c9c9c9]">UDOM CIVE, Dodoma, Tanzania</p></div>
          <LangSwitch />
        </div>
      </footer>
    </>
  );
}
