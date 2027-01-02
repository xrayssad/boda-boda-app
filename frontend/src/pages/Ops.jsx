import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { WarningIcon } from '../components/icons';
import { BatteryCell, BatterySetup, EnergyReport } from '../components/Energy';
import MapView from '../components/MapView';
import { DayBars, Page, Rating, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useApp } from '../lib/app';
import { STATUS, VEHICLES, clock, dayName, money } from '../lib/format';
import { useLive } from '../lib/live';

export default function Ops() {
  const { t, say } = useApp();
  const [filter, setFilter] = useState('all');
  const [setup, setSetup] = useState(null);
  const { data, error, refresh } = useLive(() => api.get('/ops/overview/'), { topic: 'twendego/ride/request', every: 4000 });
  const vehicles = useMemo(() => (data?.drivers || []).filter((d) => d.is_verified && d.lat != null && d.is_online)
    .map((d) => ({ ...d, type: d.vehicle_type, title: `${d.name}, ${d.plate}` })), [data?.drivers]);
  if (!data) return <Page wide title={t('Operations', 'Usimamizi')}>{error ? <p role="alert">{error.message}</p> : <Spinner label={t('Loading…', 'Inapakia…')} />}</Page>;

  const { kpis } = data;
  const act = async (url, body, done) => { try { await api.post(url, body); say(done); refresh(); } catch (e) { say(e.message, 'error'); } };
  const pending = data.drivers.filter((d) => !d.is_verified);
  const list = { all: data.drivers, online: data.drivers.filter((d) => d.is_online), pending }[filter];
  const total = data.vehicles.reduce((sum, v) => sum + v.rides, 0) || 1;
  const th = 'py-2.5 pr-4 text-left text-sm font-medium text-mute';

  return (
    <Page wide title={t('Operations', 'Usimamizi')}>
      {data.alerts.map((a) => (
        <div key={a.id} role="alert" className="mb-4 flex flex-wrap items-center gap-4 rounded bg-bad px-4 py-3 text-night">
          <WarningIcon size={28} weight="fill" className="shrink-0" aria-hidden="true" />
          <p className="flex-1"><b>SOS: {a.by}</b>, {t('ride', 'safari')} #{a.ride}, {clock(a.created_at)}</p>
          <Link className="link flex min-h-[48px] items-center" to={`/track/${a.share_token}`} target="_blank">{t('See trip', 'Ona safari')}</Link>
          <button type="button" className="btn bg-night text-snow" onClick={() => act(`/ops/alerts/${a.id}/resolve/`, {}, t('Alert resolved', 'Tukio limetatuliwa'))}>{t('Mark resolved', 'Imetatuliwa')}</button>
        </div>
      ))}
      <dl className="mb-8 grid grid-cols-2 gap-y-6 border-y border-line py-6 md:grid-cols-3 lg:grid-cols-6">
        {[
          [t('Live rides', 'Safari sasa hivi'), kpis.live_rides],
          [t('Drivers online', 'Madereva hewani'), kpis.drivers_online],
          [t('Completed today', 'Zilizokamilika leo'), kpis.completed_today],
          [t('Cancelled today', 'Zilizoghairiwa leo'), kpis.cancelled_today],
          [t('Fares today', 'Nauli za leo'), money(kpis.fares_today)],
          [t('Average rating', 'Wastani wa nyota'), kpis.rating ?? '–'],
        ].map(([name, value]) => <div key={name} className="flex flex-col-reverse pr-4"><dt className="text-sm text-mute">{name}</dt><dd className="figures whitespace-nowrap text-2xl font-extrabold tracking-tight">{value}</dd></div>)}
      </dl>
      <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
        <div>
          <MapView className="h-[420px] overflow-hidden rounded" vehicles={vehicles} scrollZoom={false} label={t('Drivers online', 'Madereva hewani')} />
          <p className="mt-2 text-sm text-mute">{t('White: free. Orange: on a ride.', 'Nyeupe: yuko huru. Machungwa: ana safari.')}</p>
        </div>
        <div className="space-y-10">
          <DayBars days={data.days} caption={t('Fares, last 14 days', 'Nauli, siku 14 zilizopita')} format={(d) => `${money(d.amount)}, ${d.rides} ${t('rides', 'safari')}`}
            dayLabel={(d, style) => (style ? dayName(d, style) : Number(d.slice(8)))} />
          <section>
            <h2 className="mb-3 font-bold">{t('Completed rides by type', 'Safari zilizokamilika kwa aina')}</h2>
            <ul className="space-y-2.5">
              {data.vehicles.map((v) => (
                <li key={v.vehicle_type} className="grid grid-cols-[88px_1fr_40px] items-center gap-3 text-sm">
                  <span>{t(...VEHICLES[v.vehicle_type].name)}</span>
                  <span className="h-4 bg-mute" style={{ width: `${(v.rides / total) * 100}%` }} />
                  <span className="figures text-right font-bold">{v.rides}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <section className="mt-12">
        <h2 className="mb-2 text-xl font-extrabold tracking-tight">{t('Live rides', 'Safari sasa hivi')}</h2>
        {data.live.length === 0 ? <p className="text-mute">{t('No rides are running right now.', 'Hakuna safari inayoendelea kwa sasa.')}</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[640px]">
            <thead><tr className="border-b border-line">{['#', t('Route', 'Njia'), t('Customer', 'Mteja'), t('Driver', 'Dereva'), t('Status', 'Hali'), t('Fare', 'Nauli')].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
            <tbody>{data.live.map((r) => (
              <tr key={r.id} className="border-b border-line"><td className="py-3 pr-4">{r.id}</td><td className="pr-4">{r.pickup.name} {t('to', 'hadi')} {r.dropoff.name}</td><td className="pr-4">{r.customer.name}</td><td className="pr-4">{r.driver?.name || '–'}</td><td className="pr-4 font-bold">{t(...STATUS[r.status])}</td><td className="whitespace-nowrap">{money(r.fare)}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <EnergyReport />

      <section className="mt-12">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold tracking-tight">{t('Drivers', 'Madereva')}</h2>
          <div className="flex flex-wrap gap-2">{[['all', t('All', 'Wote')], ['online', t('Online', 'Hewani')], ['pending', `${t('Waiting for approval', 'Wanasubiri')} (${pending.length})`]].map(([key, name]) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`min-h-[48px] rounded border-2 px-3 text-sm font-bold ${filter === key ? 'border-brand bg-raised' : 'border-line text-mute hover:text-snow'}`}>{name}</button>
          ))}</div>
        </div>
        <div className="overflow-x-auto"><table className="w-full min-w-[900px]">
          <thead><tr className="border-b border-line">{[t('Name', 'Jina'), t('Vehicle', 'Chombo'), t('Plate', 'Namba'), t('Battery', 'Betri'), t('Rating', 'Nyota'), t('Trips', 'Safari'), t('Status', 'Hali'), ''].map((h, i) => <th key={i} className={th}>{h}</th>)}</tr></thead>
          <tbody>{list.map((d) => (
            <tr key={d.id} className="border-b border-line">
              <td className="py-3 pr-4"><span className="block font-bold">{d.name}</span><span className="text-sm text-mute">{d.phone}</span></td>
              <td className="pr-4">{t(...VEHICLES[d.vehicle_type].name)}, {d.vehicle_model}</td><td className="whitespace-nowrap pr-4">{d.plate}</td><td className="py-2 pr-4"><BatteryCell driver={d} /></td><td className="pr-4"><Rating value={d.rating} /></td><td className="pr-4">{d.trips}</td>
              <td className="pr-4">{!d.is_verified ? t('Waiting for approval', 'Anasubiri') : d.busy ? t('On a ride', 'Ana safari') : d.is_online ? t('Online', 'Hewani') : t('Offline', 'Nje ya hewa')}</td>
              <td className="whitespace-nowrap text-right"><button type="button" className="link min-h-[48px] px-2 text-sm" aria-label={t(`Battery of ${d.plate}`, `Betri ya ${d.plate}`)} onClick={() => setSetup(d)}>{t('Battery', 'Betri')}</button>{d.is_verified
                ? <button type="button" disabled={d.busy} className="link min-h-[48px] px-2 text-sm disabled:text-mute" onClick={() => act(`/ops/drivers/${d.id}/verify/`, { verified: false }, t(`${d.name} suspended`, `${d.name} amesimamishwa`))}>{t('Suspend', 'Simamisha')}</button>
                : <button type="button" className="btn-solid" onClick={() => act(`/ops/drivers/${d.id}/verify/`, { verified: true }, t(`${d.name} approved`, `${d.name} amekubaliwa`))}>{t('Approve', 'Kubali')}</button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>
      <BatterySetup driver={setup && data.drivers.find((d) => d.id === setup.id)} onClose={() => setSetup(null)} onSaved={refresh} />
    </Page>
  );
}
