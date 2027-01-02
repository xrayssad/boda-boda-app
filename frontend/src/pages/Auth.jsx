import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { homeFor, useApp } from '../lib/app';
import { VEHICLES } from '../lib/format';
import { WarningCircleIcon } from '../components/icons';
import { Field, TopBar } from '../components/ui';

export default function Auth({ mode }) {
  const { t, user, demo, signIn } = useApp();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [params] = useSearchParams();
  const [role, setRole] = useState(params.get('role') === 'driver' ? 'driver' : 'customer');
  const [form, setForm] = useState({ vehicle_type: 'boda' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const signup = mode === 'signup';
  const bind = (name) => ({ name, value: form[name] || '', onChange: (e) => setForm({ ...form, [name]: e.target.value }) });

  useEffect(() => { if (user) navigate(state?.from || homeFor(user), { replace: true }); }, [user, navigate, state]);

  const run = async (request) => {
    setBusy(true);
    setError('');
    try { signIn(await request()); } catch (problem) { setError(problem.message); } finally { setBusy(false); }
  };
  const submit = (e) => {
    e.preventDefault();
    run(() => (signup ? api.post('/auth/register/', { ...form, role, battery_kwh: form.battery_kwh ? Number(form.battery_kwh) : null }) : api.post('/auth/login/', form)));
  };

  return (
    <div className="flex min-h-screen flex-col">
      <TopBar />
      <div className="grid flex-1 lg:grid-cols-2">
      <main className="mx-auto w-full max-w-[400px] px-4 py-8 md:py-12">
        <h1 className="title mb-6">{signup ? t('Create your account', 'Fungua akaunti') : t('Welcome back', 'Karibu tena')}</h1>
        {signup && (
          <div className="mb-5 grid grid-cols-2 gap-2" role="group" aria-label={t('Account type', 'Aina ya akaunti')}>
            {[['customer', t('I need rides', 'Nahitaji usafiri')], ['driver', t('I want to drive', 'Nataka kuendesha')]].map(([key, name]) => (
              <button key={key} type="button" aria-pressed={role === key} onClick={() => setRole(key)}
                className={`min-h-[48px] rounded border-2 px-2 font-bold ${role === key ? 'border-brand bg-raised' : 'border-line text-mute hover:text-snow'}`}>{name}</button>
            ))}
          </div>
        )}
        <form onSubmit={submit} className="space-y-4">
          {signup ? (
            <>
              <Field label={t('Full name', 'Jina kamili')} autoComplete="name" required {...bind('name')} />
              <Field label={t('Phone number', 'Namba ya simu')} type="tel" autoComplete="tel" placeholder="0712 345 678" required {...bind('phone')} />
              <Field label={t('Email (optional)', 'Barua pepe (si lazima)')} type="email" autoComplete="email" {...bind('email')} />
              {role === 'driver' && (
                <>
                  <div>
                    <label htmlFor="vehicle" className="mb-2 block font-bold">{t('Vehicle type', 'Aina ya chombo')}</label>
                    <select id="vehicle" className="field" {...bind('vehicle_type')}>
                      {['boda', 'bajaji', 'car', 'xl'].map((v) => <option key={v} value={v}>{t(...VEHICLES[v].name)}</option>)}
                    </select>
                  </div>
                  <Field label={t('Vehicle model', 'Modeli')} placeholder="Bajaj Boxer 150" required {...bind('vehicle_model')} />
                  <Field label={t('Plate number', 'Namba ya usajili')} placeholder="MC 123 ABC" required {...bind('plate')} />
                  <Field label={t('Electric? Battery size in kWh (optional)', 'Cha umeme? Ukubwa wa betri kwa kWh (si lazima)')} type="number" inputMode="decimal" min="0.1" max="200" step="any" placeholder="3.0"
                    hint={t('Volts × Ah ÷ 1000. Leave empty for fuel.', 'Volti × Ah ÷ 1000. Acha wazi kama ni mafuta.')} {...bind('battery_kwh')} />
                </>
              )}
            </>
          ) : (
            <Field label={t('Phone or email', 'Simu au barua pepe')} autoComplete="username" required {...bind('identifier')} />
          )}
          <Field label={t('Password', 'Nenosiri')} type="password" autoComplete={signup ? 'new-password' : 'current-password'} required
            hint={signup ? t('At least 8 characters, not a common password.', 'Angalau herufi 8, lisiwe la kawaida.') : ''} {...bind('password')} />
          {error && <p role="alert" className="notice font-bold text-bad"><WarningCircleIcon weight="fill" className="shrink-0" aria-hidden="true" />{error}</p>}
          <button className="btn-main min-h-[56px] w-full text-lg" disabled={busy}>{signup ? t('Create account', 'Fungua akaunti') : t('Log in', 'Ingia')}</button>
        </form>
        <p className="mt-5 text-mute">
          {signup ? t('Already have an account?', 'Una akaunti tayari?') : t('New to TwendeGo?', 'Mgeni TwendeGo?')}{' '}
          <Link className="link text-snow" to={signup ? '/login' : '/signup'} state={state}>{signup ? t('Log in', 'Ingia') : t('Create an account', 'Fungua akaunti')}</Link>
        </p>
        {demo && !signup && (
          <div className="mt-8 border-t border-line pt-6">
            <p className="mb-3 font-bold">{t('Try a demo account', 'Jaribu akaunti ya mfano')}</p>
            <div className="grid grid-cols-3 gap-2">
              {[['customer', t('Customer', 'Mteja')], ['driver', t('Driver', 'Dereva')], ['admin', t('Operations', 'Usimamizi')]].map(([key, name]) => (
                <button key={key} type="button" className="btn-quiet !px-2" disabled={busy} onClick={() => run(() => api.post('/auth/demo/', { role: key }))}>{name}</button>
              ))}
            </div>
          </div>
        )}
      </main>
      <img src={role === 'driver' && signup ? '/images/slide2.avif' : '/images/photos/boda.webp'} alt="" className="hidden h-full max-h-[calc(100vh-64px)] w-full object-cover lg:sticky lg:top-0 lg:block" />
      </div>
    </div>
  );
}
