import { useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faGlobe, faStar, faXmark } from '@fortawesome/free-solid-svg-icons';
import { homeFor, useApp } from '../lib/app';

export function Logo({ dark = true }) {
  return (
    <span className="flex items-center gap-2.5">
      <img src="/images/logo-192.png" alt="" width="34" height="34" />
      <span className={`font-display text-[21px] font-extrabold tracking-tight [font-stretch:112%] ${dark ? 'text-white' : ''}`}>TwendeGo</span>
    </span>
  );
}

export function LangSwitch() {
  const { lang, setLang } = useApp();
  return (
    <button type="button" aria-label={lang === 'en' ? 'Badili lugha: Kiswahili' : 'Change language: English'} onClick={() => setLang(lang === 'en' ? 'sw' : 'en')}
      className="flex min-h-[40px] items-center gap-2 rounded-full px-3 font-medium hover:bg-white/15">
      <FontAwesomeIcon icon={faGlobe} />
      <span className="hidden sm:inline">{lang === 'en' ? 'Kiswahili' : 'English'}</span>
      <span className="sm:hidden" aria-hidden="true">{lang === 'en' ? 'SW' : 'EN'}</span>
    </button>
  );
}

const TABS = {
  customer: [['/ride', 'Ride', 'Safari'], ['/activity', 'Activity', 'Historia'], ['/wallet', 'Wallet', 'Wallet'], ['/account', 'Account', 'Akaunti']],
  driver: [['/driver', 'Drive', 'Endesha'], ['/earnings', 'Earnings', 'Mapato'], ['/activity', 'Activity', 'Historia'], ['/wallet', 'Wallet', 'Wallet'], ['/account', 'Account', 'Akaunti']],
  admin: [['/ops', 'Operations', 'Usimamizi']],
};

export function TopBar() {
  const { user, t, signOut } = useApp();
  const navigate = useNavigate();
  const tabs = TABS[user?.role] || [];
  return (
    <header className="z-20 shrink-0 bg-ink text-white">
      <div className="mx-auto flex min-h-[64px] max-w-[1280px] flex-wrap items-center gap-x-3 px-4 md:gap-x-6 md:px-8">
        <Link to={user ? homeFor(user) : '/'} aria-label="TwendeGo"><Logo /></Link>
        <nav className="order-last -mx-1 flex w-full gap-1 overflow-x-auto pb-2 md:order-none md:mx-0 md:w-auto md:pb-0">
          {tabs.map(([to, en, sw]) => (
            <NavLink key={to} to={to} className={({ isActive }) => `rounded-full px-3.5 py-2 font-medium ${isActive ? 'bg-sun text-ink' : 'hover:bg-white/15'}`}>
              {t(en, sw)}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <LangSwitch />
          {user ? (
            <button type="button" className="min-h-[40px] rounded-full px-3 font-medium hover:bg-white/15"
              onClick={async () => { await signOut(); navigate('/'); }}>{t('Log out', 'Toka')}</button>
          ) : (
            <>
              <Link to="/login" className="flex min-h-[40px] items-center rounded-full px-3 font-medium hover:bg-white/15">{t('Log in', 'Ingia')}</Link>
              <Link to="/signup" className="hidden min-h-[40px] items-center rounded-full bg-sun px-4 font-semibold text-ink hover:bg-[#ffc533] sm:flex">{t('Sign up', 'Jisajili')}</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function Page({ title, children, wide }) {
  return (
    <div className="flex min-h-screen flex-col">
      <TopBar />
      <main className={`mx-auto w-full flex-1 px-4 py-8 md:px-8 ${wide ? 'max-w-[1280px]' : 'max-w-[860px]'}`}>
        {title && <h1 className="mb-6 text-4xl font-bold tracking-tight">{title}</h1>}
        {children}
      </main>
    </div>
  );
}

export function Modal({ open, onClose, title, children }) {
  const ref = useRef(null);
  const { t } = useApp();
  const heading = useId();
  useEffect(() => {
    if (open && !ref.current.open) ref.current.showModal();
    if (!open && ref.current.open) ref.current.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={heading} onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[min(440px,calc(100vw-24px))] rounded-2xl p-0">
      {open && (
        <div className="p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 id={heading} className="text-2xl font-bold tracking-tight">{title}</h2>
            <button type="button" onClick={onClose} aria-label={t('Close', 'Funga')}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-fill hover:bg-line"><FontAwesomeIcon icon={faXmark} /></button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function Rating({ value }) {
  const { t } = useApp();
  if (!value) return <span className="text-mute">{t('New', 'Mpya')}</span>;
  return <span className="whitespace-nowrap font-medium"><FontAwesomeIcon icon={faStar} className="text-xs" /> {Number(value).toFixed(1)}</span>;
}

export function Field({ label, hint, ...props }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-medium">{label}</label>
      <input id={id} className="field" {...props} />
      {hint && <p className="mt-1 text-sm text-mute">{hint}</p>}
    </div>
  );
}

export function Spinner({ label }) {
  return (
    <div role="status" className="grid min-h-[40vh] place-items-center text-mute">
      <span className="flex items-center gap-3"><span className="h-6 w-6 animate-spin rounded-full border-[3px] border-line border-t-ink" />{label}</span>
    </div>
  );
}

/** One series of daily values: columns with a value on hover, focus or tap, plus a table for screen readers. */
export function DayBars({ days, format, dayLabel, caption }) {
  const [active, setActive] = useState(null);
  const max = Math.max(...days.map((d) => d.amount), 1);
  const best = days.reduce((a, d, i) => (d.amount > days[a].amount ? i : a), 0);
  const shown = active ?? best;
  return (
    <figure onMouseLeave={() => setActive(null)}>
      <figcaption className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="font-semibold">{caption}</span>
        <span className="text-sm text-mute">{dayLabel(days[shown].date, 'long')}: <b className="text-ink">{format(days[shown])}</b></span>
      </figcaption>
      <div className="flex h-40 items-end border-b border-line" aria-hidden="true">
        {days.map((day, i) => (
          <div key={day.date} onMouseEnter={() => setActive(i)} onClick={() => setActive(i)} className="flex h-full flex-1 items-end justify-center">
            <div className={`w-full max-w-[24px] rounded-t ${i === shown ? 'bg-brand' : 'bg-[#a9bce0]'}`}
              style={{ height: `${(day.amount / max) * 100}%`, marginInline: 2 }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex text-center text-xs text-mute" aria-hidden="true">
        {days.map((day) => <span key={day.date} className="flex-1">{dayLabel(day.date)}</span>)}
      </div>
      <table className="sr-only">
        <caption>{caption}</caption>
        <tbody>{days.map((day) => <tr key={day.date}><th scope="row">{dayLabel(day.date, 'long')}</th><td>{format(day)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
