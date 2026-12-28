import axios from 'axios';

export const API_URL = import.meta.env.VITE_API_URL || `http://${window.location.hostname}:8000/api`;

// The free Render server can take over 30 seconds to wake up.
const http = axios.create({ baseURL: API_URL, timeout: 60000 });
const TOKEN_KEY = 'twendego_token';

export const token = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (value) => (value ? localStorage.setItem(TOKEN_KEY, value) : localStorage.removeItem(TOKEN_KEY)),
};

http.interceptors.request.use((config) => {
  if (token.get()) config.headers.Authorization = `Token ${token.get()}`;
  return config;
});

// Swahili for the errors people meet most; anything else shows as sent.
const SWAHILI = {
  'Wrong phone, email or password.': 'Simu, barua pepe au nenosiri si sahihi.',
  'Wrong PIN. Ask the customer for the 4-digit PIN in their app.': 'PIN si sahihi. Muulize mteja PIN ya tarakimu 4 iliyo kwenye app yake.',
  'This price has expired. Check prices again.': 'Muda wa bei hii umeisha. Angalia bei tena.',
  'You already have a ride in progress.': 'Tayari una safari inayoendelea.',
  'This ride was taken by another driver.': 'Safari hii imechukuliwa na dereva mwingine.',
  'Your wallet balance is too low for this ride. Top up or pay another way.': 'Salio halitoshi. Ongeza salio au lipa kwa njia nyingine.',
  'This promo code is not valid.': 'Kodi hii ya punguzo si sahihi.',
  'This promo code is for your first ride only.': 'Kodi hii ni ya safari ya kwanza tu.',
  'You have already used this promo code.': 'Umeshatumia kodi hii.',
  'Tips are paid from your wallet, and the balance is too low.': 'Bakshishi hulipwa kwa wallet, na salio halitoshi.',
  'Pickup and destination are the same place.': 'Unapoanzia na unapoenda ni sehemu moja.',
};

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function send(method, url, data, params) {
  try {
    return (await http.request({ method, url, data, params })).data;
  } catch (error) {
    const swahili = document.documentElement.lang === 'sw';
    if (!error.response) {
      throw new ApiError(swahili
        ? 'Imeshindikana kufikia TwendeGo. Angalia mtandao wako, kisha jaribu tena.'
        : 'Cannot reach TwendeGo. Check your connection and try again.', 0);
    }
    const { status, data: body } = error.response;
    if (status === 401 && token.get()) {
      token.set(null);
      window.dispatchEvent(new Event('twendego:signed-out'));
    }
    const text = (body?.error || `Error ${status}`).replace(/^[a-z_.]+: /, '');
    throw new ApiError((swahili && SWAHILI[text]) || text, status);
  }
}

export const api = {
  get: (url, params) => send('get', url, undefined, params),
  post: (url, data = {}) => send('post', url, data),
  patch: (url, data) => send('patch', url, data),
  delete: (url) => send('delete', url),
};
