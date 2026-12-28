import { useCallback, useEffect, useRef, useState } from 'react';

// Browsers block ws:// from https pages, so the local default is for http only.
const MQTT_URL = import.meta.env.VITE_MQTT_URL
  || (window.location.protocol === 'http:' ? `ws://${window.location.hostname}:9001` : null);

const listeners = new Map(); // topic -> Set of callbacks
let client = null;
let starting = false;

async function start() {
  if (!MQTT_URL || starting) return;
  starting = true;
  const { default: mqtt } = await import('mqtt');
  client = mqtt.connect(MQTT_URL, { reconnectPeriod: 5000, connectTimeout: 8000 });
  client.on('connect', () => listeners.forEach((_, topic) => client.subscribe(topic)));
  client.on('message', (topic) => listeners.get(topic)?.forEach((callback) => callback()));
  client.on('error', () => {}); // polling keeps the screen right while this reconnects
}

function subscribe(topic, callback) {
  start();
  if (!listeners.has(topic)) {
    listeners.set(topic, new Set());
    if (client?.connected) client.subscribe(topic);
  }
  listeners.get(topic).add(callback);
  return () => {
    const callbacks = listeners.get(topic);
    callbacks?.delete(callback);
    if (callbacks?.size === 0) {
      listeners.delete(topic);
      if (client?.connected) client.unsubscribe(topic);
    }
  };
}

/**
 * Keep `data` fresh: re-read when MQTT signals a change on `topic`, and poll
 * as a safety net (slower while MQTT is up). Pass load = null to pause.
 */
export function useLive(load, { topic, every = 3000 } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const turn = useRef(0);
  const enabled = Boolean(load);

  const refresh = useCallback(async () => {
    if (!loadRef.current) return;
    const mine = ++turn.current;
    try {
      const next = await loadRef.current();
      if (mine === turn.current) { setData(next); setError(null); } // drop replies that arrive out of order
    } catch (problem) {
      if (mine === turn.current) setError(problem);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    let timer;
    let stopped = false;
    const loop = async () => {
      await refresh();
      if (!stopped) timer = setTimeout(loop, topic && client?.connected ? every * 2.5 : every);
    };
    loop();
    const off = topic ? subscribe(topic, refresh) : null;
    return () => { stopped = true; turn.current++; clearTimeout(timer); off?.(); };
  }, [enabled, topic, every, refresh]);

  return { data, error, refresh, setData };
}
