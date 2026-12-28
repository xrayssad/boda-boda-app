import { useCallback, useEffect, useState } from 'react';
import { Field, Modal, Page, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useApp } from '../lib/app';
import { money, signedMoney, when } from '../lib/format';

const KIND = {
  topup: ['Top-up', 'Kuongeza salio'], ride: ['Ride', 'Safari'], earning: ['Ride earning', 'Mapato ya safari'],
  commission: ['Commission on cash ride', 'Kamisheni ya safari ya taslimu'], tip: ['Tip', 'Bakshishi'],
};

export default function Wallet() {
  const { t, say, user } = useApp();
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('10000');
  const load = useCallback(() => api.get('/wallet/').then(setData).catch((e) => say(e.message, 'error')), [say]);
  useEffect(() => { load(); }, [load]);

  const topUp = async (e) => {
    e.preventDefault();
    try {
      await api.post('/wallet/top-up/', { amount: Number(amount) });
      setOpen(false);
      say(t(`${money(amount)} added`, `${money(amount)} imeongezwa`));
      load();
    } catch (error) { say(error.message, 'error'); }
  };

  return (
    <Page title={t('Wallet', 'Wallet')}>
      {!data ? <Spinner label={t('Loading…', 'Inapakia…')} /> : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-5 rounded-2xl bg-ink p-7 text-white">
            <div><p className="text-[#c5d0e6]">{t('Balance', 'Salio')}</p><p className="text-5xl font-bold tracking-tight">{money(data.balance).replace('TSh -', '−TSh ')}</p></div>
            {data.can_top_up && <button type="button" className="btn bg-white text-ink hover:bg-line" onClick={() => setOpen(true)}>{t('Top up', 'Ongeza salio')}</button>}
          </div>
          {user.role === 'driver' && <p className="mt-4 text-mute">{t('You keep cash fares in hand, so the commission on them comes out of this wallet.', 'Nauli ya taslimu unabaki nayo, hivyo kamisheni yake hukatwa kwenye wallet hii.')}</p>}
          <h2 className="mb-2 mt-10 text-2xl font-bold tracking-tight">{t('Transactions', 'Miamala')}</h2>
          {data.transactions.length === 0 && <p className="text-mute">{t('Your payments will appear here.', 'Malipo yako yataonekana hapa.')}</p>}
          <ul className="divide-y divide-line">
            {data.transactions.map((x) => (
              <li key={x.id} className="flex justify-between gap-4 py-3.5">
                <span><span className="block font-semibold">{t(...KIND[x.kind])}</span><span className="text-sm text-mute">{x.kind === 'topup' ? '' : `${x.description}, `}{when(x.created_at)}</span></span>
                <span className={`whitespace-nowrap font-semibold ${x.amount > 0 ? 'text-go' : ''}`}>{signedMoney(x.amount)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={t('Top up', 'Ongeza salio')}>
        <form onSubmit={topUp}>
          <p className="mb-4 rounded-lg bg-[#fff3d6] px-4 py-3">{t('This is a sandbox. No real money moves.', 'Hii ni ya majaribio. Hakuna pesa halisi inayotumika.')}</p>
          <Field label={t('Amount (TSh)', 'Kiasi (TSh)')} type="number" min="1000" max="500000" step="500" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          <div className="mt-3 grid grid-cols-3 gap-2">{[5000, 10000, 20000].map((n) => <button key={n} type="button" className="btn-light !px-1" onClick={() => setAmount(String(n))}>{n.toLocaleString()}</button>)}</div>
          <button className="btn-dark mt-5 w-full">{t('Add', 'Ongeza')} {money(amount)}</button>
        </form>
      </Modal>
    </Page>
  );
}
