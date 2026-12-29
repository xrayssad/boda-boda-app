import { useCallback, useEffect, useState } from 'react';
import { InfoIcon } from '../components/icons';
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
          <div className="flex flex-wrap items-end justify-between gap-5 border-y border-line py-6">
            <div><p className="text-mute">{t('Balance', 'Salio')}</p><p className="figures text-[44px] font-extrabold leading-tight tracking-tight">{money(data.balance).replace('TSh -', '−TSh ')}</p></div>
            {data.can_top_up && <button type="button" className="btn-main" onClick={() => setOpen(true)}>{t('Top up', 'Ongeza salio')}</button>}
          </div>
          {user.role === 'driver' && <p className="mt-4 text-mute">{t('You keep cash fares in hand, so the commission on them comes out of this wallet.', 'Nauli ya taslimu unabaki nayo, hivyo kamisheni yake hukatwa kwenye wallet hii.')}</p>}
          <h2 className="mb-2 mt-10 text-xl font-extrabold tracking-tight">{t('Transactions', 'Miamala')}</h2>
          {data.transactions.length === 0 && <p className="text-mute">{t('Your payments will appear here.', 'Malipo yako yataonekana hapa.')}</p>}
          <ul className="divide-y divide-line">
            {data.transactions.map((x) => (
              <li key={x.id} className="flex justify-between gap-4 py-4">
                <span><span className="block font-bold">{t(...KIND[x.kind])}</span><span className="text-sm text-mute">{x.kind === 'topup' ? '' : `${x.description}, `}{when(x.created_at)}</span></span>
                <span className={`figures whitespace-nowrap font-bold ${x.amount > 0 ? 'text-ok' : ''}`}>{signedMoney(x.amount)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={t('Top up', 'Ongeza salio')}>
        <form onSubmit={topUp}>
          <p className="notice mb-4"><InfoIcon className="shrink-0" aria-hidden="true" />{t('This is a sandbox. No real money moves.', 'Hii ni ya majaribio. Hakuna pesa halisi inayotumika.')}</p>
          <Field label={t('Amount (TSh)', 'Kiasi (TSh)')} type="number" min="1000" max="500000" step="500" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          <div className="mt-3 grid grid-cols-3 gap-2">{[5000, 10000, 20000].map((n) => <button key={n} type="button" className="btn-quiet figures !px-1" onClick={() => setAmount(String(n))}>{n.toLocaleString()}</button>)}</div>
          <button className="btn-main mt-5 w-full">{t('Add', 'Ongeza')} {money(amount)}</button>
        </form>
      </Modal>
    </Page>
  );
}
