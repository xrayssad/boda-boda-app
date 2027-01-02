import { useEffect, useMemo, useState } from 'react';
import { LightningIcon, WarningIcon } from './icons';
import MapView from './MapView';
import { Field, Modal, Spinner } from './ui';
import { API_URL, api } from '../lib/api';
import { useApp } from '../lib/app';
import { clock, money, when } from '../lib/format';
import { useLive } from '../lib/live';

export const units = (kwh) => `${kwh.toFixed(kwh < 10 ? 2 : 1)} kWh`;
const percent = (value) => `${Math.round(value)}%`;

const SOURCES = {
  meter: ['Measured', 'Imepimwa'],
  battery: ['From battery %', 'Kwa % ya betri'],
  estimate: ['Estimate', 'Makadirio'],
};
const WARNINGS = {
  low_battery: ['Battery low', 'Chaji ndogo'],
  hot_battery: ['Battery too hot', 'Betri ina joto kali'],
  no_position: ['Location lost on a ride', 'Location imepotea safarini'],
};

/** Battery, range and warnings of one vehicle, for the drivers table. */
export function BatteryCell({ driver }) {
  const { t } = useApp();
  return (
    <>
      {!driver.battery_kwh ? <span className="text-mute">{t('Not set as electric', 'Si cha umeme')}</span>
        : driver.battery_percent == null ? <span className="text-mute">{t('No reading yet', 'Bado hakuna taarifa')}</span>
          : (
            <>
              <span className="figures block whitespace-nowrap font-bold">{percent(driver.battery_percent)}, {t('about', 'takriban')} {Math.round(driver.range_km)} km</span>
              <span className="block text-sm text-mute">{when(driver.battery_at)}</span>
            </>
          )}
      {driver.warnings.map((w) => <span key={w} className="flex items-center gap-1.5 text-sm font-bold text-bad"><WarningIcon size={16} weight="fill" aria-hidden="true" />{t(...WARNINGS[w])}</span>)}
    </>
  );
}

/** Battery size and tracker key of one vehicle. */
export function BatterySetup({ driver, onClose, onSaved }) {
  const { t, say } = useApp();
  const [size, setSize] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setSize(driver?.battery_kwh ?? ''); setKey(''); }, [driver?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (work) => { setBusy(true); try { await work(); onSaved(); } catch (e) { say(e.message, 'error'); } finally { setBusy(false); } };
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      await api.post(`/ops/drivers/${driver.id}/battery/`, { battery_kwh: size === '' ? null : Number(size) });
      say(t('Battery saved', 'Betri imehifadhiwa'));
    });
  };
  const makeKey = () => run(async () => setKey((await api.post(`/ops/drivers/${driver.id}/device-key/`)).key));
  return (
    <Modal open={Boolean(driver)} onClose={onClose} title={driver ? `${driver.plate}` : ''}>
      {driver && (
        <div className="space-y-6">
          <form onSubmit={save} className="space-y-4">
            <Field label={t('Battery size (kWh)', 'Ukubwa wa betri (kWh)')} type="number" inputMode="decimal" min="0.1" max="200" step="any" value={size} onChange={(e) => setSize(e.target.value)}
              hint={t('Volts × Ah ÷ 1000. For example 72 V 42 Ah is 3.0. Leave empty for a fuel vehicle.', 'Volti × Ah ÷ 1000. Mfano 72 V 42 Ah ni 3.0. Acha wazi kama kinatumia mafuta.')} />
            <button className="btn-main w-full" disabled={busy}>{t('Save battery', 'Hifadhi betri')}</button>
          </form>
          <div className="space-y-3 border-t border-line pt-5">
            <h3 className="font-bold">{t('Tracker on the vehicle', 'Kifaa kwenye chombo')}</h3>
            {key ? (
              <>
                <p className="text-sm text-mute">{t('Copy this key into the tracker now. It is shown only once.', 'Nakili ufunguo huu kwenye kifaa sasa. Unaonyeshwa mara moja tu.')}</p>
                <code className="block select-all break-all rounded bg-raised px-4 py-3">{key}</code>
                <p className="break-all text-sm text-mute">POST {API_URL}/telemetry/ (X-Device-Key)</p>
              </>
            ) : (
              <>
                <p className="text-sm text-mute">{driver.has_device
                  ? t('This vehicle has a key. A new one stops the old one.', 'Chombo hiki kina ufunguo. Mpya utazima wa zamani.')
                  : t('A tracker sends battery and position by itself, so the driver types nothing.', 'Kifaa hutuma betri na mahali chenyewe, dereva haandiki chochote.')}</p>
                <button type="button" className="btn-quiet w-full" disabled={busy} onClick={makeKey}>{driver.has_device ? t('Replace key', 'Badilisha ufunguo') : t('Create key', 'Tengeneza ufunguo')}</button>
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Where the vehicle was at each moment of a trip, with its battery and speed there. */
function Trail({ id, onClose }) {
  const { t, say } = useApp();
  const [data, setData] = useState(null);
  const [at, setAt] = useState(0);
  useEffect(() => {
    setData(null);
    if (!id) return undefined;
    let live = true;
    api.get(`/ops/rides/${id}/trail/`).then((r) => { if (live) { setData(r); setAt(0); } }).catch((e) => { say(e.message, 'error'); onClose(); });
    return () => { live = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const path = useMemo(() => data?.points.map((p) => [p.lat, p.lon]), [data]);
  const point = data?.points[at];
  const vehicles = useMemo(() => (point ? [{ id: 'v', type: data.ride.vehicle_type, mine: true, lat: point.lat, lon: point.lon }] : []), [point, data]);
  const facts = point && [
    [t('Position', 'Mahali'), `${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}`],
    point.speed_kmh != null && [t('Speed', 'Kasi'), `${Math.round(point.speed_kmh)} km/h`],
    point.battery_percent != null && [t('Battery', 'Betri'), percent(point.battery_percent)],
    point.voltage != null && [t('Voltage', 'Volti'), `${point.voltage.toFixed(1)} V`],
    point.current != null && [t('Current', 'Mkondo wa umeme'), `${point.current.toFixed(1)} A`],
    point.battery_temp_c != null && [t('Battery temperature', 'Joto la betri'), `${Math.round(point.battery_temp_c)} °C`],
    point.cell_min_v != null && point.cell_max_v != null && [t('Cells, lowest to highest', 'Seli, chini hadi juu'), `${point.cell_min_v.toFixed(2)} – ${point.cell_max_v.toFixed(2)} V`],
  ].filter(Boolean);
  const energy = data?.ride.energy;
  return (
    <Modal open={Boolean(id)} onClose={onClose} title={`${t('Trip', 'Safari')} #${id}`}>
      {!data ? <Spinner label={t('Loading…', 'Inapakia…')} /> : (
        <div className="space-y-4">
          <MapView className="h-64 overflow-hidden rounded" pickup={data.ride.pickup} dropoff={data.ride.dropoff} route={path.length > 1 ? path : data.ride.route} vehicles={vehicles} fitKey={id} padding={30} scrollZoom={false} label={t('Where the vehicle was', 'Chombo kilikuwa wapi')} />
          {point ? (
            <>
              <label className="block">
                <span className="flex justify-between gap-4 font-bold"><span>{t('Time', 'Muda')}</span><span className="figures">{clock(point.at)}</span></span>
                <input type="range" className="mt-1 h-12 w-full accent-brand" min="0" max={data.points.length - 1} value={at} aria-valuetext={clock(point.at)} onChange={(e) => setAt(Number(e.target.value))} />
              </label>
              <dl aria-live="polite" className="divide-y divide-line border-y border-line">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-mute">{k}</dt><dd className="figures text-right font-bold">{v}</dd></div>)}</dl>
            </>
          ) : <p className="notice">{t('No positions were recorded on this trip. The map shows the booked route.', 'Hakuna location iliyorekodiwa safari hii. Ramani inaonyesha njia iliyopangwa.')}</p>}
          {energy && <p><b className="figures">{units(energy.kwh)}</b>, {money(energy.cost)}, {t(...SOURCES[energy.source]).toLowerCase()}{data.ride.driven_km != null && `. ${t('Driven', 'Kimetembea')} ${data.ride.driven_km} km`}</p>}
        </div>
      )}
    </Modal>
  );
}

/** Units, cost and efficiency of the electric fleet, and every trip behind them. */
export function EnergyReport() {
  const { t } = useApp();
  const [days, setDays] = useState(1);
  const [open, setOpen] = useState(null);
  const { data, error, refresh } = useLive(() => api.get('/ops/energy/', { days }), { topic: 'twendego/ride/request', every: 15000 });
  useEffect(() => { refresh(); }, [days, refresh]);
  const th = 'py-2.5 pr-4 text-left text-sm font-medium text-mute';
  const s = data?.summary;
  return (
    <section className="mt-12">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-extrabold tracking-tight"><LightningIcon weight="fill" className="text-brand" aria-hidden="true" />{t('Electricity', 'Umeme')}</h2>
        <div className="flex gap-2">{[[1, t('Today', 'Leo')], [7, t('7 days', 'Siku 7')], [31, t('31 days', 'Siku 31')]].map(([n, name]) => (
          <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)} className={`min-h-[48px] rounded border-2 px-3 text-sm font-bold ${days === n ? 'border-brand bg-raised' : 'border-line text-mute hover:text-snow'}`}>{name}</button>
        ))}</div>
      </div>
      {!data ? <p className="text-mute" role={error ? 'alert' : undefined}>{error ? error.message : t('Loading…', 'Inapakia…')}</p> : (
        <>
          <dl className="grid grid-cols-2 gap-y-6 border-y border-line py-6 lg:grid-cols-4">
            {[
              [t('Units used', 'Units zilizotumika'), units(s.kwh)],
              [t('Cost of electricity', 'Gharama ya umeme'), money(s.cost)],
              [t('Share of fares', 'Sehemu ya nauli'), s.fares ? `${((100 * s.cost) / s.fares).toFixed(1)}%` : '–'],
              [t('Measured use per km', 'Matumizi kwa km'), s.wh_per_km ? `${s.wh_per_km} Wh` : '–'],
            ].map(([name, value]) => <div key={name} className="flex flex-col-reverse pr-4"><dt className="text-sm text-mute">{name}</dt><dd className="figures whitespace-nowrap text-2xl font-extrabold tracking-tight">{value}</dd></div>)}
          </dl>
          <p className="mt-2 text-sm text-mute">
            {t(`At ${money(data.price)} per unit for new trips.`, `Kwa ${money(data.price)} kwa unit kwa safari mpya.`)}{' '}
            {s.measured_percent != null && t(`${s.measured_percent}% of the units were measured; the rest are estimates.`, `${s.measured_percent}% ya units zimepimwa; zilizobaki ni makadirio.`)}
          </p>
          {data.trips.length === 0 ? <p className="mt-4 text-mute">{t('No trips by electric vehicles in this period. Set a battery size under Drivers.', 'Hakuna safari za vyombo vya umeme kipindi hiki. Weka ukubwa wa betri kwenye Madereva.')}</p> : (
            <div className="mt-4 max-h-[480px] overflow-auto"><table className="w-full min-w-[820px]">
              <thead><tr className="border-b border-line">{[t('Ended', 'Iliisha'), t('Driver', 'Dereva'), t('Route', 'Njia'), 'Km', 'Units', t('Battery', 'Betri'), t('Cost', 'Gharama'), ''].map((h, i) => <th key={i} className={th}>{h}</th>)}</tr></thead>
              <tbody>{data.trips.map((r) => (
                <tr key={r.id} className="border-b border-line">
                  <td className="whitespace-nowrap py-3 pr-4">{when(r.completed_at)}</td>
                  <td className="pr-4">{r.driver?.name || '–'}<span className="block text-sm text-mute">{r.driver?.plate}</span></td>
                  <td className="pr-4">{r.pickup.name} {t('to', 'hadi')} {r.dropoff.name}</td>
                  <td className="figures pr-4">{(r.driven_km || r.distance_km).toFixed(1)}</td>
                  <td className="figures whitespace-nowrap pr-4"><b>{units(r.energy.kwh)}</b><span className="block text-sm text-mute">{t(...SOURCES[r.energy.source])}</span>{r.energy.high && <span className="block text-sm font-bold text-bad">{t('High use', 'Matumizi makubwa')}</span>}</td>
                  <td className="figures whitespace-nowrap pr-4">{r.energy.battery_start != null && r.energy.battery_end != null ? `${percent(r.energy.battery_start)} → ${percent(r.energy.battery_end)}` : '–'}</td>
                  <td className="figures whitespace-nowrap pr-4">{money(r.energy.cost)}</td>
                  <td className="text-right"><button type="button" className="link min-h-[48px] whitespace-nowrap px-2 text-sm" aria-label={t(`Show trip ${r.id} on the map`, `Onyesha safari ${r.id} kwenye ramani`)} onClick={() => setOpen(r.id)}>{t('Show on map', 'Ona ramani')}</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </>
      )}
      <Trail id={open} onClose={() => setOpen(null)} />
    </section>
  );
}
