// Backend endpoints. Set VITE_API_URL / VITE_MQTT_URL in production (e.g. Vercel).
// Without them, the app talks to the same host the page was opened from, so it
// also works from a phone on the same Wi-Fi (http://192.168.x.x:5173).
const { protocol, hostname } = window.location;

export const API_URL =
  import.meta.env.VITE_API_URL || `${protocol}//${hostname}:8000/api`;

export const MQTT_URL =
  import.meta.env.VITE_MQTT_URL || `${protocol === 'https:' ? 'wss' : 'ws'}://${hostname}:9001`;
