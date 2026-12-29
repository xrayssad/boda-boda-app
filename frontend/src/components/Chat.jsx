import { useEffect, useRef, useState } from 'react';
import { PaperPlaneRightIcon } from './icons';
import { api } from '../lib/api';
import { useApp } from '../lib/app';
import { clock } from '../lib/format';
import { Modal } from './ui';

export default function Chat({ open, onClose, rideId, name, messages, onSent }) {
  const { t, say, user } = useApp();
  const [text, setText] = useState('');
  const end = useRef(null);
  const quick = user.role === 'driver'
    ? [t('I have arrived', 'Nimefika'), t('I am 2 minutes away', 'Nimebakiza dakika 2'), t('Where are you standing?', 'Umesimama wapi?')]
    : [t('I am at the gate', 'Nipo getini'), t('Please bring a helmet', 'Naomba helmet'), t('I am coming now', 'Nakuja sasa')];

  useEffect(() => { if (open) end.current?.scrollIntoView({ block: 'end' }); }, [open, messages?.length]);

  const send = async (body) => {
    if (!body.trim()) return;
    setText('');
    try { onSent(await api.post(`/rides/${rideId}/messages/`, { text: body })); } catch (error) { setText(body); say(error.message, 'error'); }
  };

  return (
    <Modal open={open} onClose={onClose} title={name}>
      <div className="flex h-72 flex-col gap-2 overflow-y-auto" aria-live="polite">
        {messages?.length ? messages.map((m) => (
          <div key={m.id} className={`max-w-[80%] rounded px-4 py-2 ${m.mine ? 'self-end bg-snow text-night' : 'self-start bg-raised'}`}>
            {m.text}<span className={`ml-2 text-xs ${m.mine ? '' : 'text-mute'}`}>{clock(m.created_at)}</span>
          </div>
        )) : <p className="m-auto text-mute">{t('Send the first message.', 'Tuma ujumbe wa kwanza.')}</p>}
        <span ref={end} />
      </div>
      <div className="my-3 flex flex-wrap gap-2">
        {quick.map((q) => <button key={q} type="button" onClick={() => send(q)} className="min-h-[48px] rounded border border-line px-3 text-sm font-bold hover:bg-raised">{q}</button>)}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input className="field" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} aria-label={t('Message', 'Ujumbe')} placeholder={t('Write a message', 'Andika ujumbe')} />
        <button className="btn-solid !px-3" aria-label={t('Send', 'Tuma')}><PaperPlaneRightIcon weight="fill" /></button>
      </form>
    </Modal>
  );
}
