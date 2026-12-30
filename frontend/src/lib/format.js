export const money = (amount) => `TSh ${Math.round(Number(amount) || 0).toLocaleString('en-US')}`;

export const signedMoney = (amount) => `${amount < 0 ? '−' : '+'}${money(Math.abs(amount))}`;

const locale = () => (document.documentElement.lang === 'sw' ? 'sw-TZ' : 'en-GB');

export const when = (value) => new Date(value).toLocaleString(locale(), {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
});

export const clock = (value) => new Date(value).toLocaleTimeString(locale(), {
  hour: '2-digit', minute: '2-digit', hour12: false,
});

export const dayName = (isoDate, style = 'short') => new Date(`${isoDate}T12:00:00`).toLocaleDateString(locale(), {
  weekday: style, ...(style === 'long' ? { day: 'numeric', month: 'short' } : {}),
});

export const VEHICLES = {
  boda: { name: ['Boda', 'Boda'], hint: ['Beats the traffic', 'Hukwepa foleni'] },
  bajaji: { name: ['Bajaji', 'Bajaji'], hint: ['Covered, up to 3 people', 'Ina paa, hadi watu 3'] },
  car: { name: ['Car', 'Gari'], hint: ['Private car, up to 4 people', 'Gari binafsi, hadi watu 4'] },
  xl: { name: ['XL', 'Gari kubwa'], hint: ['Up to 6 people and luggage', 'Hadi watu 6 na mizigo'] },
  parcel: { name: ['Parcel', 'Kifurushi'], hint: ['A boda delivers your package', 'Boda hupeleka mzigo wako'] },
};

export const PAYMENTS = {
  cash: ['Cash', 'Pesa taslimu'],
  wallet: ['TwendeGo wallet', 'Wallet ya TwendeGo'],
  mpesa: ['M-Pesa', 'M-Pesa'],
  mixx: ['Mixx by Yas', 'Mixx by Yas'],
  airtel: ['Airtel Money', 'Airtel Money'],
};

export const STATUS = {
  pending: ['Finding a driver', 'Tunatafuta dereva'],
  accepted: ['Driver on the way', 'Dereva yuko njiani'],
  arrived: ['Driver has arrived', 'Dereva amefika'],
  in_progress: ['On trip', 'Safarini'],
  completed: ['Completed', 'Imekamilika'],
  cancelled: ['Cancelled', 'Imeghairiwa'],
};

export const DODOMA = { lat: -6.1755, lon: 35.7525 };

/** The point `share` (0 to 1) of the way along a [[lat, lon], ...] path. */
export function along(path, share) {
  const legs = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
  let left = legs.reduce((a, b) => a + b, 0) * share;
  for (let i = 0; i < legs.length; i++) {
    if (legs[i] && left <= legs[i]) {
      const f = left / legs[i];
      return [path[i][0] + (path[i + 1][0] - path[i][0]) * f, path[i][1] + (path[i + 1][1] - path[i][1]) * f];
    }
    left -= legs[i];
  }
  return path[path.length - 1];
}

export const locate = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) return reject(new Error('unavailable'));
  return navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }), reject,
    { enableHighAccuracy: true, timeout: 10000 },
  );
});
