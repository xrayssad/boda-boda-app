import { useState } from 'react';
import { ChatCircleIcon, PhoneIcon, ShareNetworkIcon, WarningIcon } from './icons';
import { api } from '../lib/api';
import { useApp } from '../lib/app';
import { locate } from '../lib/format';
import { useLive } from '../lib/live';
import Chat from './Chat';
import { Modal } from './ui';

export const rideTopic = (ride) => (ride?.share_token ? `twendego/ride/${ride.share_token}` : undefined);

/** The signature route. The line stays grey while the trip itself has not started. */
export function Stops({ ride }) {
  const ahead = ['pending', 'accepted', 'arrived'].includes(ride.status);
  return (
    <ol className="relative space-y-4 pl-8">
      <span aria-hidden="true" className={`route-line bottom-3 left-[4.5px] top-3 ${ahead ? 'is-ahead' : ''}`} />
      {[ride.pickup, ride.dropoff].map((stop, i) => (
        <li key={i} className="relative font-bold first-of-type:!mt-0">
          <span aria-hidden="true" className={`absolute -left-8 top-1.5 ${i ? 'stop-square' : 'stop-dot'}`} />
          {stop.name}
        </li>
      ))}
    </ol>
  );
}

/** The same route in two short lines, for lists. */
export function RouteRow({ ride }) {
  const { t } = useApp();
  return (
    <span className="relative block pl-6 font-bold">
      <span aria-hidden="true" className={`route-line bottom-3 left-[4.5px] top-3 ${ride.status === 'completed' ? '' : 'is-ahead'}`} />
      <span aria-hidden="true" className="stop-dot absolute left-0 top-1.5" />
      <span className="block truncate">{ride.pickup.name}</span>
      <span className="sr-only"> {t('to', 'hadi')} </span>
      <span aria-hidden="true" className="stop-square absolute bottom-1.5 left-0" />
      <span className="block truncate">{ride.dropoff.name}</span>
    </span>
  );
}

/** Call, chat, share and SOS: the same four actions for customer and driver. */
export function TripActions({ ride, other }) {
  const { t, say, user } = useApp();
  const [chat, setChat] = useState(false);
  const [sos, setSos] = useState(false);
  const [seen, setSeen] = useState(0);
  const { data, setData } = useLive(() => api.get(`/rides/${ride.id}/messages/`), { topic: rideTopic(ride), every: 5000 });
  const theirs = data?.messages.filter((m) => !m.mine).length || 0;
  const unread = chat ? 0 : theirs - seen;

  const share = async () => {
    const url = `${window.location.origin}/track/${ride.share_token}`;
    try {
      if (navigator.share) await navigator.share({ title: 'TwendeGo', text: t('Follow my trip', 'Fuatilia safari yangu'), url });
      else { await navigator.clipboard.writeText(url); say(t('Trip link copied', 'Link ya safari imenakiliwa')); }
    } catch (error) {
      if (error.name !== 'AbortError') window.prompt(t('Copy this link', 'Nakili link hii'), url);
    }
  };

  const raise = async () => {
    const here = await locate().catch(() => ({}));
    try {
      await api.post(`/rides/${ride.id}/sos/`, here);
      setSos(false);
      say(t('Alert sent to TwendeGo operations', 'Taarifa imetumwa kituo cha TwendeGo'));
    } catch (error) { say(error.message, 'error'); }
  };

  const item = 'relative flex min-h-[64px] flex-col items-center justify-center gap-1 rounded bg-raised text-sm font-bold hover:bg-line active:bg-line';
  return (
    <>
      <div className="grid grid-cols-4 gap-2">
        <a href={`tel:${other.phone}`} className={item}><PhoneIcon />{t('Call', 'Piga')}</a>
        <button type="button" className={item} onClick={() => setChat(true)}>
          <ChatCircleIcon weight={unread > 0 ? 'fill' : undefined} />{t('Chat', 'Ujumbe')}
          {unread > 0 && <span className="absolute right-2 top-1.5 grid h-5 min-w-[20px] place-items-center rounded-full bg-bad px-1 text-xs text-night">{unread}<span className="sr-only"> {t('new', 'mpya')}</span></span>}
        </button>
        <button type="button" className={item} onClick={share}><ShareNetworkIcon />{t('Share', 'Shiriki')}</button>
        <button type="button" className={`${item} text-bad`} onClick={() => setSos(true)}><WarningIcon />SOS</button>
      </div>
      <Chat open={chat} onClose={() => { setChat(false); setSeen(theirs); }} rideId={ride.id} name={other.name} messages={data?.messages} onSent={setData} />
      <Modal open={sos} onClose={() => setSos(false)} title={t('Do you need help?', 'Unahitaji msaada?')}>
        <p className="mb-5 text-mute">{t('We send your location and trip details to TwendeGo operations. For police or ambulance, call 112.', 'Tunatuma mahali ulipo na taarifa za safari kwa kituo cha TwendeGo. Kwa polisi au gari la wagonjwa, piga 112.')}</p>
        <div className="grid gap-2">
          <button type="button" className="btn-danger" onClick={raise}>{t('Send alert to TwendeGo', 'Tuma taarifa TwendeGo')}</button>
          <a className="btn-quiet" href="tel:112">{t('Call 112', 'Piga 112')}</a>
          {user.emergency_contact && <a className="btn-quiet" href={`tel:${user.emergency_contact}`}>{t('Call my emergency contact', 'Mpigie mtu wangu wa dharura')}</a>}
        </div>
      </Modal>
    </>
  );
}
