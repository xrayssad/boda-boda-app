import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { InfoIcon, WarningCircleIcon } from '../components/icons';
import { api, token } from './api';

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

export const homeFor = (user) => ({ driver: '/driver', admin: '/ops' }[user?.role] || '/ride');

export function AppProvider({ children }) {
  const [lang, setLang] = useState(() => localStorage.getItem('twendego_lang') || 'en');
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(!token.get());
  const [demo, setDemo] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem('twendego_lang', lang);
  }, [lang]);

  const say = useCallback((text, kind = 'info') => setToast({ text, kind, id: Date.now() }), []);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshUser = useCallback(async () => {
    const { user: fresh } = await api.get('/me/');
    setUser(fresh);
    return fresh;
  }, []);

  useEffect(() => {
    api.get('/health/').then((h) => setDemo(h.demo_mode)).catch(() => {});
    if (token.get()) refreshUser().catch(() => {}).finally(() => setReady(true));
    const signedOut = () => setUser(null);
    window.addEventListener('twendego:signed-out', signedOut);
    return () => window.removeEventListener('twendego:signed-out', signedOut);
  }, [refreshUser]);

  const signIn = useCallback((session) => {
    token.set(session.token);
    setUser(session.user);
    return session.user;
  }, []);

  const signOut = useCallback(async () => {
    await api.post('/auth/logout/').catch(() => {});
    token.set(null);
    setUser(null);
  }, []);

  const t = useCallback((en, sw) => (lang === 'sw' ? sw : en), [lang]);

  const value = useMemo(
    () => ({ lang, setLang, t, user, ready, demo, say, signIn, signOut, refreshUser }),
    [lang, t, user, ready, demo, say, signIn, signOut, refreshUser],
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--tabs,0px)+16px)] z-[3000] flex justify-center px-4">
        {toast && (
          <div className={`flex items-center gap-3 rounded px-4 py-3 font-bold text-night ${toast.kind === 'error' ? 'bg-bad' : 'bg-snow'}`}>
            {toast.kind === 'error' ? <WarningCircleIcon weight="fill" className="shrink-0" aria-hidden="true" /> : <InfoIcon weight="fill" className="shrink-0" aria-hidden="true" />}
            {toast.text}
          </div>
        )}
      </div>
    </AppContext.Provider>
  );
}
