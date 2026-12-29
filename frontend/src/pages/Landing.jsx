import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChatCircleIcon, KeyIcon, ShareNetworkIcon, WarningIcon } from '../components/icons';
import MapView from '../components/MapView';
import PlaceInput from '../components/PlaceInput';
import Vehicle from '../components/Vehicle';
import { LangSwitch, Logo, TopBar } from '../components/ui';
import { api } from '../lib/api';
import { homeFor, useApp } from '../lib/app';
import { DODOMA, VEHICLES, money } from '../lib/format';
import { savePlan } from '../lib/plan';

const SAFETY = [
  [KeyIcon, ['A PIN starts the trip', 'PIN ndiyo huanzisha safari'], ['Your driver needs the 4-digit PIN in your app, so you never leave with the wrong person.', 'Dereva anahitaji PIN ya tarakimu 4 iliyo kwenye app yako, ili usiondoke na mtu asiye sahihi.']],
  [ShareNetworkIcon, ['Share your trip', 'Shiriki safari yako'], ['Send a link and family can follow the map live. They need no account.', 'Tuma link, na familia ifuatilie ramani moja kwa moja. Hawahitaji akaunti.']],
  [WarningIcon, ['SOS button', 'Kitufe cha SOS'], ['One tap alerts our operations desk with your location, and 112 is right beside it.', 'Bonyeza mara moja kituo chetu kipate taarifa na mahali ulipo. Namba 112 iko pembeni.']],
  [ChatCircleIcon, ['Chat with your driver', 'Ongea na dereva'], ['Explain exactly where you are standing without leaving the app.', 'Eleza ulipo hasa bila kutoka kwenye app.']],
];

const PLACE = {
  udom: { name: 'University of Dodoma (UDOM)', lat: -6.2092, lon: 35.80204 },
  nyerere: { name: 'Nyerere Square', lat: -6.17858, lon: 35.74731 },
  station: { name: 'Dodoma Railway Station', lat: -6.18394, lon: 35.74938 },
  mkapa: { name: 'Benjamin Mkapa Hospital', lat: -6.23006, lon: 35.84728 },
  kariakoo: { name: 'Kariakoo', lat: -6.82042, lon: 39.27581 },
  mlimani: { name: 'Mlimani City', lat: -6.77179, lon: 39.22161 },
  airport: { name: 'Julius Nyerere International Airport', lat: -6.87419, lon: 39.20752 },
  coco: { name: 'Coco Beach', lat: -6.76908, lon: 39.28219 },
};
const CITIES = [
  ['Dodoma', 'dodoma', ['Sunset over the houses of Dodoma', 'Machweo juu ya nyumba za Dodoma'], [['udom', 'nyerere'], ['station', 'udom'], ['nyerere', 'mkapa']]],
  ['Dar es Salaam', 'kariakoo', ['Morning crowds at Kariakoo market', 'Asubuhi katika soko la Kariakoo'], [['kariakoo', 'mlimani'], ['airport', 'kariakoo'], ['mlimani', 'coco']]],
];
const CREDITS = [
  ['Moto-taxi en Tanzanie', 'Bertrand Lacote', 'Moto-taxi_en_Tanzanie.jpg'],
  ['Bodaboda in Bagamoyo', 'Rasheedhrasheed', 'Bodaboda_in_bagamoyo.jpg'],
  ['Transporteurs de motos', 'Happiraphael', 'Transporteurs_de_motos_%C3%A0_Dar_Es_Salam.jpg'],
  ['Dodoma modern housing', 'Rasheedhrasheed', 'DODOMA_MODERN_HOUSING.jpg'],
  ['Kariakoo Waking Up', 'Ismizotz', 'Kariakoo_Waking_Up.jpg'],
];

function Photo({ name, alt, className, ...props }) {
  return <img src={`/images/photos/${name}.webp`} srcSet={`/images/photos/${name}-sm.webp 800w, /images/photos/${name}.webp 1600w`} alt={alt} className={className} {...props} />;
}

export default function Landing() {
  const { t, user, say } = useApp();
  const navigate = useNavigate();
  const [pickup, setPickup] = useState(null);
  const [dropoff, setDropoff] = useState(null);
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const top = useRef(null);

  useEffect(() => { setQuote(null); }, [pickup, dropoff]);

  const ask = async (from, to) => {
    setBusy(true);
    try { setQuote(await api.post('/estimate/', { pickup: from, dropoff: to })); } catch (error) { say(error.message, 'error'); } finally { setBusy(false); }
  };
  const seePrices = (e) => {
    e.preventDefault();
    if (pickup && dropoff) ask(pickup, dropoff);
    else say(t('Choose a pickup and a destination from the list.', 'Chagua unapoanzia na unapoenda kutoka kwenye orodha.'), 'error');
  };
  const tryTrip = (from, to) => {
    setPickup(PLACE[from]);
    setDropoff(PLACE[to]);
    top.current.scrollIntoView();
    ask(PLACE[from], PLACE[to]);
  };
  const goBook = (extra = {}) => {
    savePlan({ pickup, dropoff, ...extra });
    navigate(user ? homeFor(user) : '/login');
  };

  return (
    <>
      <TopBar />
      <main>
        <section ref={top} className="relative isolate">
          <Photo name="hero" sizes="100vw" fetchpriority="high" alt={t('A boda carrying a passenger along a curving Tanzanian road', 'Boda ikimbeba abiria kwenye barabara ya Tanzania')}
            className="h-[300px] w-full object-cover object-[68%_60%] md:absolute md:inset-0 md:-z-10 md:h-full" />
          <div className="mx-auto max-w-[1280px] md:min-h-[680px] md:px-8 md:py-12">
            <div className="relative -mt-4 rounded-t-sheet bg-surface px-4 pb-8 pt-6 md:mt-0 md:w-[460px] md:rounded md:p-8">
              <h1 className="text-[34px] font-extrabold leading-[1.1] tracking-tight md:text-[42px]">
                {t('Get there by boda, bajaji or car', 'Fika kwa boda, bajaji au gari')}
              </h1>
              <p className="mt-3 text-lg text-mute">{t('See the price before you book, then follow your driver live.', 'Ona bei kabla ya kuagiza, kisha mfuatilie dereva wako live.')}</p>
              <form onSubmit={seePrices} className="mt-6">
                <div className="route-fields">
                <PlaceInput kind="pickup" label={t('Pickup location', 'Unapoanzia')} placeholder={t('Pickup location', 'Unapoanzia')} value={pickup} onChange={setPickup} withGps />
                <PlaceInput kind="dropoff" label={t('Where to?', 'Unaenda wapi?')} placeholder={t('Where to?', 'Unaenda wapi?')} value={dropoff} onChange={setDropoff} near={pickup || DODOMA} />
                <span aria-hidden="true" className="route-line" />
                </div>
                {!quote && <button className="btn-main mt-4 min-h-[56px] w-full text-lg" disabled={busy}>{busy ? t('Checking prices…', 'Tunaangalia bei…') : t('See prices', 'Ona bei')}</button>}
              </form>
              {quote && (
                <div className="mt-4" aria-live="polite">
                  <MapView className="mb-3 h-44 overflow-hidden rounded md:absolute md:bottom-0 md:left-[calc(100%+24px)] md:top-0 md:mb-0 md:h-auto md:w-[min(676px,calc(100vw-560px))]"
                    scrollZoom={false} padding={40} label={t('Your route', 'Njia yako')} pickup={pickup} dropoff={dropoff} route={quote.route} fitKey={quote.quote_id} />
                  <p className="mb-1 text-mute">{quote.distance_km} km, {t('about', 'takriban')} {quote.duration_min} {t('min', 'dk')}</p>
                  <ul className="divide-y divide-line">
                    {quote.options.map((o) => (
                      <li key={o.vehicle_type}>
                        <button type="button" onClick={() => goBook({ vehicle: o.vehicle_type })} className="flex w-full items-center min-h-[56px] gap-4 py-2 text-left hover:bg-raised">
                          <Vehicle type={o.vehicle_type} className="h-7 w-7 shrink-0" />
                          <span className="flex-1 font-bold">{t(...VEHICLES[o.vehicle_type].name)}</span>
                          <span className="figures text-lg font-extrabold">{money(o.fare)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button type="button" onClick={() => goBook()} className="btn-main mt-4 min-h-[56px] w-full text-lg">{user ? t('Continue booking', 'Endelea kuagiza') : t('Log in to book', 'Ingia ili uagize')}</button>
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-[1280px] px-4 py-12 md:py-16 md:px-8">
          <h2 className="text-[28px] font-extrabold leading-tight tracking-tight md:text-[34px]">{t('Pick your ride', 'Chagua usafiri wako')}</h2>
          <div className="mt-6 grid gap-6 md:grid-cols-2 md:gap-10">
            <ul className="order-last divide-y divide-line border-y border-line md:order-first md:self-start">
              {['boda', 'bajaji', 'car', 'xl', 'parcel'].map((type) => (
                <li key={type}>
                  <button type="button" onClick={() => goBook({ vehicle: type })} className="flex min-h-[76px] w-full items-center gap-4 py-3 text-left hover:bg-surface">
                    <Vehicle type={type} className="h-8 w-8 shrink-0" />
                    <span className="min-w-0 flex-1"><span className="block text-lg font-extrabold">{t(...VEHICLES[type].name)}</span><span className="block text-mute">{t(...VEHICLES[type].hint)}</span></span>
                    <span className="link shrink-0">{t('Book', 'Agiza')}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-1">
              {[['boda', 'object-[30%_100%]'], ['bajaji', 'object-[60%_70%]']].map(([photo, position]) => (
                <Photo key={photo} name={photo} sizes="(min-width: 768px) 620px, 50vw" loading="lazy" alt="" className={`h-40 w-full rounded object-cover md:h-full md:max-h-[220px] ${position}`} />
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-[1280px] px-4 pb-20 md:px-8">
          <h2 className="text-[28px] font-extrabold leading-tight tracking-tight md:text-[34px]">{t('Trips people know', 'Safari zinazojulikana')}</h2>
          <p className="mt-2 text-lg text-mute">{t('Choose one to see its price now.', 'Chagua moja uone bei yake sasa.')}</p>
          <div className="mt-8 grid gap-10 md:grid-cols-2">
            {CITIES.map(([city, photo, alt, trips]) => (
              <div key={city}>
                <Photo name={photo} sizes="(min-width: 768px) 620px, 100vw" loading="lazy" alt={t(...alt)} className="h-60 w-full rounded object-cover" />
                <h3 className="mt-5 text-xl font-extrabold">{city}</h3>
                <ul className="mt-1 divide-y divide-line">
                  {trips.map(([from, to]) => (
                    <li key={from + to}><button type="button" onClick={() => tryTrip(from, to)} className="flex min-h-[56px] w-full items-center justify-between gap-4 text-left hover:bg-surface">
                      <span className="font-bold">{PLACE[from].name} {t('to', 'hadi')} {PLACE[to].name}</span><span className="link shrink-0">{t('See price', 'Ona bei')}</span>
                    </button></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section className="border-y border-line bg-surface">
          <div className="mx-auto max-w-[1280px] px-4 py-12 md:py-16 md:px-8">
            <h2 className="text-[28px] font-extrabold leading-tight tracking-tight md:text-[34px]">{t('Safe from pickup to drop-off', 'Salama tangu mwanzo hadi mwisho')}</h2>
            <dl className="mt-8 grid gap-x-14 gap-y-8 md:grid-cols-2">
              {SAFETY.map(([Icon, title, text]) => (
                <div key={title[0]} className="flex gap-5">
                  <Icon size={28} className="shrink-0" aria-hidden="true" />
                  <div><dt className="text-lg font-bold">{t(...title)}</dt><dd className="mt-1 max-w-[46ch] text-mute">{t(...text)}</dd></div>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="mx-auto grid max-w-[1280px] items-center gap-10 px-4 py-12 md:py-16 md:grid-cols-2 md:px-8 lg:gap-16">
          <img src="/images/slide2.avif" alt={t('Boda riders in orange vests waiting with their motorcycles', 'Madereva wa boda wenye vizibao vya machungwa wakisubiri na pikipiki zao')} loading="lazy" className="aspect-[4/3] w-full rounded object-cover" />
          <div>
            <h2 className="text-[28px] font-extrabold leading-tight tracking-tight md:text-[34px]">{t('Drive when you want, keep 85% of every fare', 'Endesha ukitaka, baki na 85% ya kila nauli')}</h2>
            <p className="mt-4 max-w-[52ch] text-lg text-mute">{t('See the fare and the distance before you accept. Promo discounts never come out of your pay.', 'Ona nauli na umbali kabla ya kukubali. Punguzo la promo halikatwi kwenye malipo yako.')}</p>
            <div className="mt-6 flex flex-wrap items-center gap-5">
              <Link to="/signup?role=driver" className="btn-solid">{t('Register as a driver', 'Jisajili kama dereva')}</Link>
              <Link to="/login" className="link flex min-h-[48px] items-center">{t('Already driving? Log in', 'Tayari ni dereva? Ingia')}</Link>
            </div>
          </div>
        </section>
      </main>
      <footer className="border-t border-line bg-surface">
        <div className="mx-auto max-w-[1280px] px-4 py-12 md:px-8">
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div><Logo /><p className="mt-3 text-mute">UDOM CIVE, Dodoma, Tanzania</p></div>
            <LangSwitch />
          </div>
          <details className="mt-8 text-sm text-mute">
            <summary className="min-h-[48px] w-max cursor-pointer py-3">{t('Photo credits', 'Wapiga picha')}</summary>
            <ul className="mt-3 space-y-1">
              {CREDITS.map(([title, author, file]) => (
                <li key={file}><a className="underline" href={`https://commons.wikimedia.org/wiki/File:${file}`}>{title}</a>, {author}, <a className="underline" href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>, {t('resized and cropped', 'zimepunguzwa na kukatwa')}</li>
              ))}
            </ul>
          </details>
        </div>
      </footer>
    </>
  );
}
