import { useEffect, useState } from 'react';
import { DayBars, Page, Rating, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useApp } from '../lib/app';
import { dayName, money } from '../lib/format';

export default function Earnings() {
  const { t, say } = useApp();
  const [data, setData] = useState(null);
  useEffect(() => { api.get('/driver/earnings/').then(setData).catch((e) => say(e.message, 'error')); }, [say]);
  if (!data) return <Page title={t('Earnings', 'Mapato')}><Spinner label={t('Loading…', 'Inapakia…')} /></Page>;
  const rows = [
    [t('Today', 'Leo'), `${money(data.today.amount)}, ${data.today.rides} ${t('trips', 'safari')}`],
    [t('All trips', 'Safari zote'), data.trips],
    [t('Rating', 'Nyota'), <Rating key="r" value={data.rating} />],
    [t('Tips', 'Bakshishi'), money(data.tips)],
    [t('Wallet balance', 'Salio la wallet'), money(data.balance)],
  ];
  return (
    <Page title={t('Earnings', 'Mapato')}>
      <p className="text-mute">{t('Last 7 days, after commission', 'Siku 7 zilizopita, baada ya kamisheni')} ({data.commission_percent}%)</p>
      <p className="figures mb-8 text-[48px] font-extrabold leading-tight tracking-tight">{money(data.week.amount)}</p>
      <DayBars days={data.days} caption={t('Earnings per day', 'Mapato kwa siku')} dayLabel={dayName}
        format={(d) => `${money(d.amount)}, ${d.rides} ${t('trips', 'safari')}`} />
      <dl className="mt-10 divide-y divide-line border-y border-line">
        {rows.map(([name, value]) => <div key={name} className="flex justify-between gap-4 py-4"><dt>{name}</dt><dd className="figures text-right font-bold">{value}</dd></div>)}
      </dl>
      {data.reviews.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 text-xl font-extrabold tracking-tight">{t('What customers say', 'Wateja wanasemaje')}</h2>
          <ul className="divide-y divide-line border-y border-line">{data.reviews.map((r, i) => <li key={i} className="flex gap-4 py-4"><Rating value={r.rating} /><span>{r.feedback}</span></li>)}</ul>
        </section>
      )}
    </Page>
  );
}
