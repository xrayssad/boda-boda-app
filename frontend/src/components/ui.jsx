import { useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { ChartBarIcon, ClockCounterClockwiseIcon, GlobeIcon, MapTrifoldIcon, MotorcycleIcon, StarIcon, SteeringWheelIcon, UserIcon, WalletIcon, XIcon } from './icons';
import { homeFor, useApp } from '../lib/app';

export function Logo({ dark = true }) {
  return <span className={`text-[22px] font-extrabold tracking-tight ${dark ? 'text-snow' : ''}`}>TwendeGo</span>;
}

export function LangSwitch() {
  const { lang, setLang } = useApp();
  return (
    <button type="button" aria-label={lang === 'en' ? 'Badili lugha: Kiswahili' : 'Change language: English'} onClick={() => setLang(lang === 'en' ? 'sw' : 'en')}
      className="flex min-h-[48px] items-center gap-2 rounded px-2 font-bold hover:bg-raised lg:px-3">
      <GlobeIcon size={20} />
      <span className="hidden lg:inline">{lang === 'en' ? 'Kiswahili' : 'English'}</span>
      <span className="lg:hidden" aria-hidden="true">{lang === 'en' ? 'SW' : 'EN'}</span>
    </button>
  );
}

const TABS = {
  customer: [['/ride', 'Ride', 'Safari', MotorcycleIcon], ['/activity', 'Activity', 'Historia', ClockCounterClockwiseIcon], ['/wallet', 'Wallet', 'Wallet', WalletIcon], ['/account', 'Account', 'Akaunti', UserIcon]],
  driver: [['/driver', 'Drive', 'Endesha', SteeringWheelIcon], ['/earnings', 'Earnings', 'Mapato', ChartBarIcon], ['/activity', 'Activity', 'Historia', ClockCounterClockwiseIcon], ['/wallet', 'Wallet', 'Wallet', WalletIcon], ['/account', 'Account', 'Akaunti', UserIcon]],
  admin: [['/ops', 'Operations', 'Usimamizi', MapTrifoldIcon]],
};

export function TopBar() {
  const { user, t, signOut } = useApp();
  const navigate = useNavigate();
  const tabs = TABS[user?.role] || [];
  return (
    <header className="z-40 shrink-0 border-b border-line bg-surface">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-x-2 px-4 md:h-16 md:px-4 lg:gap-x-8 lg:px-8">
        <Link to={user ? homeFor(user) : '/'} aria-label="TwendeGo" className="flex min-h-[48px] items-center"><Logo /></Link>
        <nav className={`flex md:static md:h-full lg:gap-2 ${tabs.length > 1 ? 'tabbar border-t border-line bg-surface md:border-0' : 'h-full'}`}>
          {tabs.map(([to, en, sw, Icon]) => (
            <NavLink key={to} to={to} className={({ isActive }) => `flex min-w-[48px] flex-1 flex-col items-center justify-center gap-0.5 border-t-2 px-1 text-xs font-bold md:flex-none md:flex-row md:gap-1.5 md:border-b-2 md:border-t-0 md:px-1.5 md:text-sm lg:gap-2 lg:px-3 lg:text-base ${isActive ? 'border-brand text-snow' : 'border-transparent text-mute hover:text-snow'}`}>
              {({ isActive }) => <><Icon className={isActive ? 'text-brand' : ''} weight={isActive ? 'fill' : 'bold'} aria-hidden="true" /><span className={tabs.length > 1 ? '' : 'max-sm:sr-only'}>{t(en, sw)}</span></>}
            </NavLink>
          ))}
        </nav>
        <div className="-mr-2 ml-auto flex items-center sm:gap-1 lg:mr-0">
          <LangSwitch />
          {user ? (
            <button type="button" className="min-h-[48px] whitespace-nowrap rounded px-2 font-bold lg:px-3 hover:bg-raised"
              onClick={async () => { await signOut(); navigate('/'); }}>{t('Log out', 'Toka')}</button>
          ) : (
            <>
              <Link to="/login" className="flex min-h-[48px] items-center rounded px-3 font-bold hover:bg-raised">{t('Log in', 'Ingia')}</Link>
              <Link to="/signup" className="btn-solid !hidden sm:!inline-flex">{t('Sign up', 'Jisajili')}</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function Page({ title, children, wide }) {
  return (
    <div className="flex min-h-screen flex-col pb-[var(--tabs,0px)]">
      <TopBar />
      <main className={`mx-auto w-full flex-1 px-4 py-6 md:px-8 md:py-10 ${wide ? 'max-w-[1280px]' : 'max-w-[860px]'}`}>
        {title && <h1 className="title mb-6">{title}</h1>}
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
      className="m-0 !mt-auto max-h-[90dvh] w-full max-w-none rounded-t-sheet border border-line bg-surface p-0 text-snow md:!m-auto md:w-[440px] md:rounded">
      {open && (
        <div className="p-4 pb-6 md:p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 id={heading} className="pt-2 text-2xl font-extrabold leading-tight tracking-tight">{title}</h2>
            <button type="button" onClick={onClose} aria-label={t('Close', 'Funga')}
              className="grid h-12 w-12 shrink-0 place-items-center rounded hover:bg-raised"><XIcon /></button>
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
  return <span className="figures inline-flex items-center gap-1 whitespace-nowrap font-bold"><StarIcon size={16} weight="fill" aria-hidden="true" />{Number(value).toFixed(1)}</span>;
}

export function Field({ label, hint, ...props }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-2 block font-bold">{label}</label>
      <input id={id} className="field" {...props} />
      {hint && <p className="mt-1 text-sm text-mute">{hint}</p>}
    </div>
  );
}

export function Spinner({ label }) {
  return (
    <div role="status" className="grid min-h-[40vh] place-items-center text-mute">
      <span className="flex items-center gap-3"><span className="h-6 w-6 animate-spin rounded-full border-[3px] border-line border-t-brand" />{label}</span>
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
        <span className="text-sm text-mute">{dayLabel(days[shown].date, 'long')}: <b className="figures text-snow">{format(days[shown])}</b></span>
      </figcaption>
      <div className="flex h-40 items-end border-b border-line" aria-hidden="true">
        {days.map((day, i) => (
          <div key={day.date} onMouseEnter={() => setActive(i)} onClick={() => setActive(i)} className="flex h-full flex-1 items-end justify-center">
            <div className={`w-full max-w-[24px] ${i === shown ? 'bg-brand' : 'bg-mute'}`}
              style={{ height: `${(day.amount / max) * 100}%`, marginInline: 2 }} />
          </div>
        ))}
      </div>
      <div className={`mt-2 flex text-center text-xs text-mute ${days.length < 10 ? 'max-sm:text-[10px] max-sm:tracking-tight' : ''}`} aria-hidden="true">
        {days.map((day) => <span key={day.date} className="flex-1">{dayLabel(day.date)}</span>)}
      </div>
      <table className="sr-only">
        <caption>{caption}</caption>
        <tbody>{days.map((day) => <tr key={day.date}><th scope="row">{dayLabel(day.date, 'long')}</th><td>{format(day)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
