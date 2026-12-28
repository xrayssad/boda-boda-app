import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import MapView from '../components/MapView';
import { Stops, rideTopic } from '../components/TripBits';
import { Spinner, TopBar } from '../components/ui';
import { api } from '../lib/api';
import { useApp } from '../lib/app';
import { STATUS } from '../lib/format';
import { useLive } from '../lib/live';

/** The page behind a shared trip link. Works without an account. */
export default function Track() {
  const { token } = useParams();
  const { t } = useApp();
  const { data, error } = useLive(() => api.get(`/track/${token}/`), { topic: rideTopic({ share_token: token }), every: 4000 });
  const ride = data?.ride;
  const vehicles = useMemo(() => (ride?.position ? [{ ...ride.position, id: 'driver', type: ride.vehicle_type, mine: true }] : []), [ride?.position, ride?.vehicle_type]);
  if (!ride) {
    return <><TopBar />{error ? <div className="mx-auto max-w-[480px] px-4 py-20"><h1 className="mb-4 text-3xl font-bold tracking-tight">{error.message}</h1><Link className="btn-dark" to="/">{t('Go to TwendeGo', 'Nenda TwendeGo')}</Link></div> : <Spinner label={t('Loading trip…', 'Inapakia safari…')} />}</>;
  }
  return (
    <div className="flex h-[100dvh] flex-col">
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <main className="z-10 w-full space-y-5 bg-white p-6 shadow-float md:w-[400px] md:shrink-0">
          <div>
            <p className="text-mute">{t(`${ride.customer}'s trip`, `Safari ya ${ride.customer}`)}</p>
            <h1 aria-live="polite" className="text-[28px] font-bold tracking-tight">{t(...STATUS[ride.status])}</h1>
            {ride.status === 'in_progress' && ride.position && <p>{t(`Arriving in about ${ride.position.eta_min} min`, `Atafika baada ya dakika ${ride.position.eta_min} hivi`)}</p>}
          </div>
          <Stops ride={ride} />
          {ride.driver && <p className="flex justify-between border-t border-line pt-4"><span><b>{ride.driver.name}</b><span className="block text-sm text-mute">{ride.driver.vehicle_model}</span></span><b className="text-lg">{ride.driver.plate}</b></p>}
        </main>
        <MapView className="min-h-0 flex-1" label={t('Live trip map', 'Ramani ya safari')} pickup={ride.pickup} dropoff={ride.dropoff} route={ride.route} vehicles={vehicles} fitKey={ride.status} />
      </div>
    </div>
  );
}
