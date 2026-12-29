import { useCallback, useEffect, useState } from 'react';
import PlaceInput from '../components/PlaceInput';
import Vehicle from '../components/Vehicle';
import { Field, Page } from '../components/ui';
import { api } from '../lib/api';
import { useApp } from '../lib/app';

export default function Account() {
  const { t, say, user, refreshUser } = useApp();
  const [name, setName] = useState(user.name);
  const [contact, setContact] = useState(user.emergency_contact);
  const [places, setPlaces] = useState([]);
  const [label, setLabel] = useState('');
  const load = useCallback(() => api.get('/places/').then((r) => setPlaces(r.places)).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);

  const save = async (e) => {
    e.preventDefault();
    try {
      await api.patch('/me/', { name, emergency_contact: contact });
      const fresh = await refreshUser();
      setContact(fresh.emergency_contact);
      say(t('Changes saved', 'Mabadiliko yamehifadhiwa'));
    } catch (error) { say(error.message, 'error'); }
  };
  const put = async (key, place) => {
    if (!place) return;
    try { setPlaces((await api.post('/places/', { ...place, label: key })).places); setLabel(''); say(t('Place saved', 'Sehemu imehifadhiwa')); } catch (error) { say(error.message, 'error'); }
  };
  const remove = async (id) => { await api.delete(`/places/${id}/`).catch(() => {}); load(); };
  const extra = places.filter((p) => !['Home', 'Work'].includes(p.label));

  return (
    <Page title={t('Account', 'Akaunti')}>
      <form onSubmit={save} className="max-w-[440px] space-y-4">
        <Field label={t('Full name', 'Jina kamili')} required value={name} onChange={(e) => setName(e.target.value)} />
        <Field label={t('Phone number', 'Namba ya simu')} value={user.phone} disabled hint={t('This is how you log in.', 'Hii ndiyo unayotumia kuingia.')} />
        <Field label={t('Emergency contact', 'Mtu wa dharura')} type="tel" placeholder="0712 345 678" value={contact} onChange={(e) => setContact(e.target.value)} hint={t('One tap away on the SOS screen.', 'Utampigia kwa kubonyeza mara moja kwenye SOS.')} />
        <button className="btn-main">{t('Save changes', 'Hifadhi mabadiliko')}</button>
      </form>
      {user.driver ? (
        <section className="mt-12 flex items-center gap-5 border-t border-line pt-8">
          <Vehicle type={user.driver.vehicle_type} className="h-8 w-8 shrink-0" />
          <div><h2 className="figures text-2xl font-extrabold tracking-tight">{user.driver.plate}</h2><p className="text-mute">{user.driver.vehicle_model}. {user.driver.is_verified ? t('Approved', 'Imekubaliwa') : t('Waiting for approval', 'Inasubiri kukubaliwa')}</p></div>
        </section>
      ) : (
        <section className="mt-12 max-w-[440px] border-t border-line pt-8">
          <h2 className="mb-4 text-xl font-extrabold tracking-tight">{t('Saved places', 'Sehemu zilizohifadhiwa')}</h2>
          {[['Home', t('Home', 'Nyumbani')], ['Work', t('Work', 'Kazini')]].map(([key, title]) => (
            <div key={key} className="mb-4"><p className="mb-2 font-bold">{title}</p>
              <PlaceInput kind="dropoff" label={title} placeholder={t('Search for a place', 'Tafuta sehemu')} value={places.find((p) => p.label === key) || null} onChange={(p) => put(key, p)} /></div>
          ))}
          {extra.map((p) => (
            <div key={p.id} className="flex items-center justify-between border-t border-line py-3"><span><b>{p.label}</b><span className="block text-sm text-mute">{p.name}</span></span>
              <button type="button" className="link min-h-[48px] px-2" onClick={() => remove(p.id)}>{t('Remove', 'Ondoa')}</button></div>
          ))}
          <div className="mt-6 space-y-2.5">
            <Field label={t('Add another place', 'Ongeza sehemu nyingine')} maxLength={30} placeholder={t('Name, like Gym', 'Jina, mfano Gym')} value={label} onChange={(e) => setLabel(e.target.value)} />
            {label.trim() && <PlaceInput kind="dropoff" label={label} placeholder={t('Search for a place', 'Tafuta sehemu')} value={null} onChange={(p) => put(label.trim(), p)} />}
          </div>
        </section>
      )}
    </Page>
  );
}
