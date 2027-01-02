import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Vehicle from '../components/Vehicle';
import { units } from '../components/Energy';
import MapView from '../components/MapView';
import { RouteRow, Stops } from '../components/TripBits';
import { Modal, Page, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useApp } from '../lib/app';
import { PAYMENTS, STATUS, VEHICLES, money, when } from '../lib/format';
import { savePlan } from '../lib/plan';

export default function Activity() {
  const { t, say, user } = useApp();
  const navigate = useNavigate();
  const [rides, setRides] = useState(null);
  const [open, setOpen] = useState(null);
  const driver = user.role === 'driver';
  const load = useCallback(() => api.get('/rides/').then((r) => setRides(r.rides)).catch((e) => say(e.message, 'error')), [say]);
  useEffect(() => { load(); }, [load]);

  const show = async (ride) => {
    try { setOpen((await api.get(`/rides/${ride.id}/`)).ride); } catch (e) { say(e.message, 'error'); }
  };
  const again = (ride) => {
    savePlan({ pickup: ride.pickup, dropoff: ride.dropoff, vehicle: ride.vehicle_type });
    navigate('/ride');
  };
  const cancel = async (ride) => {
    try { await api.post(`/rides/${ride.id}/cancel/`); say(t('Ride cancelled', 'Safari imeghairiwa')); load(); } catch (e) { say(e.message, 'error'); }
  };

  const upcoming = rides?.filter((r) => r.status === 'pending' && r.scheduled_for) || [];
  const past = rides?.filter((r) => !upcoming.includes(r)) || [];
  const amount = (r) => (driver ? r.driver_earnings : r.fare);

  return (
    <Page title={t('Activity', 'Historia')}>
      {!rides ? <Spinner label={t('Loading…', 'Inapakia…')} /> : (
        <>
          {upcoming.length > 0 && (
            <section className="mb-10">
              <h2 className="mb-3 text-xl font-extrabold tracking-tight">{t('Upcoming', 'Zijazo')}</h2>
              {upcoming.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center gap-4 border-t border-line py-4">
                  <Vehicle type={r.vehicle_type} />
                  <div className="min-w-0 flex-1"><p className="mb-1 text-sm text-mute">{when(r.scheduled_for)}</p><RouteRow ride={r} /></div>
                  <button type="button" className="btn-quiet" onClick={() => cancel(r)}>{t('Cancel ride', 'Ghairi safari')}</button>
                </div>
              ))}
            </section>
          )}
          {past.length === 0 ? (
            <div className="border-t border-line py-6">
              <p className="text-xl font-bold">{t('No trips yet', 'Bado hakuna safari')}</p>
              <button type="button" className="btn-main mt-4" onClick={() => navigate(driver ? '/driver' : '/ride')}>{driver ? t('Start driving', 'Anza kuendesha') : t('Book your first ride', 'Agiza safari ya kwanza')}</button>
            </div>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {past.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => show(r)} className="flex w-full items-center gap-4 py-4 text-left hover:bg-surface">
                    <Vehicle type={r.vehicle_type} className="hidden h-7 w-7 shrink-0 text-mute sm:block" />
                    <span className="min-w-0 flex-1"><RouteRow ride={r} /><span className="mt-1 block pl-6 text-sm text-mute">{when(r.created_at)}</span></span>
                    <span className="figures shrink-0 text-right text-lg font-extrabold">{r.status === 'completed' ? money(amount(r)) : <span className="text-sm font-bold text-mute">{t(...STATUS[r.status])}</span>}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open?.status === 'completed' ? t('Receipt', 'Risiti') : t('Trip details', 'Taarifa za safari')}>
        {open && (
          <div className="space-y-5">
            <MapView className="h-40 overflow-hidden rounded" pickup={{ ...open.pickup, name: '' }} dropoff={{ ...open.dropoff, name: '' }} route={open.route} scrollZoom={false} padding={24} label={t('Trip route', 'Njia ya safari')} />
            <Stops ride={open} />
            <dl className="divide-y divide-line border-y border-line">
              {[
                [t('Trip number', 'Namba ya safari'), `#${open.id}`],
                [t('Date', 'Tarehe'), when(open.created_at)],
                [t('Ride', 'Usafiri'), `${t(...VEHICLES[open.vehicle_type].name)}, ${open.distance_km} km`],
                open.driver && !driver && [t('Driver', 'Dereva'), `${open.driver.name}${open.driver.plate ? `, ${open.driver.plate}` : ''}`],
                open.discount > 0 && [t('Fare before promo', 'Nauli kabla ya punguzo'), money(open.fare + open.discount)],
                open.discount > 0 && [t('Promo', 'Punguzo'), `−${money(open.discount)}`],
                [t('Fare', 'Nauli'), <b key="f">{money(open.fare)}</b>],
                open.tip > 0 && [t('Tip', 'Bakshishi'), money(open.tip)],
                driver && open.status === 'completed' && [t('You earned', 'Umepata'), <b key="e">{money(open.driver_earnings)}</b>],
                open.energy && [t('Electricity used', 'Umeme uliotumika'), `${units(open.energy.kwh)}, ${money(open.energy.cost)}${open.energy.source === 'estimate' ? ` (${t('estimate', 'makadirio')})` : ''}`],
                [t('Payment', 'Malipo'), t(...PAYMENTS[open.payment_method])],
              ].filter(Boolean).map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-mute">{k}</dt><dd className="figures text-right">{v}</dd></div>)}
            </dl>
            {!driver && ['completed', 'cancelled'].includes(open.status) && <button type="button" className="btn-main w-full" onClick={() => again(open)}>{t('Book again', 'Agiza tena')}</button>}
          </div>
        )}
      </Modal>
    </Page>
  );
}
