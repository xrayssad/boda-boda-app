# TwendeGo

Ride-hailing for Tanzania: boda, bajaji, car, XL and parcels. React front end, Django REST API, live updates over MQTT.

## Run the demo

```bash
docker compose up -d mosquitto   # optional: instant updates instead of polling
./start_demo.sh                  # API :8000, demo drivers, website :5180
```

Open http://localhost:5180. The login page has one-tap demo accounts (customer, driver, operations).
Promo codes: `KARIBU50` (first ride), `TWENDE20`.

### Five-minute walkthrough

1. **Prices before login.** On the home page enter *Bunge* and *UDOM*, then choose **See prices**.
2. **Two sides at once.** Log in as the customer in one window and the driver in a private window. Go online as the driver.
3. **Book a boda.** The driver sees the request with a 30-second countdown. Accept it and both maps move.
4. **PIN.** Choose **I have arrived**, try a wrong PIN, then the one on the customer's screen.
5. **Safety.** Share the trip link (it opens without an account), chat, and press SOS. The alert appears in Operations.
6. **Money.** Complete, rate and tip. Check the driver's Earnings and Wallet, then the Operations dashboard.

Presenting alone? Leave the driver offline: a demo driver accepts in about 5 seconds and drives the whole trip.

## Features

| Customer | Driver | Operations |
|---|---|---|
| Place search, GPS, choose on map | Online/offline, nearby requests | Live map of drivers and rides |
| Upfront price, surge, promo codes | Fare and distance before accepting | Approve or suspend drivers |
| Schedule ahead, parcels, saved places | Directions, PIN start | SOS alerts |
| Live tracking, PIN, chat, share, SOS | Earnings per day, reviews | Daily fares and ride mix |
| Wallet, tips, ratings, receipts, book again | Wallet with commission ledger | Electricity per trip, and where the vehicle was at each moment |

English and Swahili throughout. Works on phone and desktop.

## Reports: Prometheus and Grafana

```bash
./start_demo.sh                                          # creates the metrics token on first run
docker compose -f docker-compose.monitoring.yml up -d    # in another terminal
```

Open http://localhost:3000 (admin / admin, or set `GRAFANA_PASSWORD` first) and choose **TwendeGo fleet report**.

- **Now:** status of every vehicle, live rides, open SOS alerts.
- **One day:** choose a date for trips, parcels, km, fares and pay per vehicle, and a map of where trips started and ended.
- **Last 31 days:** daily totals and totals per vehicle.

To save a table for a report: panel menu (⋮), **Inspect**, **Data**, open **Data options**, turn on
**Apply panel transformations** (without it you get one column only), then **Download CSV**.

Figures come from completed rides in the database. Trips are bookings, not a head count, and km is the booked route
without the drive to the pickup. `/metrics` names drivers and their pay, so it answers only with `METRICS_TOKEN`.

**Online, with Grafana Cloud:** set `METRICS_TOKEN` on the API server, add a *Metrics Endpoint* scrape job named `twendego`
for `https://<your API>/metrics` with that token as Bearer, then import `monitoring/grafana/dashboards/twendego-fleet.json`.
Driver names, plates, pay and exact pickup and drop-off points are then stored with Grafana.

## Electric vehicles

Set a battery size (kWh) at sign-up or in Operations, Drivers, **Battery**. Every trip then gets its units (kWh) and their cost,
from the best evidence there is, and always says which:

| Source | How | Good to know |
|---|---|---|
| `meter` | volts x amps from a tracker on the vehicle, added up over the trip | The most exact |
| `battery` | percent at start and end x battery size | From the tracker, or typed by the driver. 1% of 3 kWh is 0.03 units, about 1 km, so short trips are rough |
| `estimate` | km x typical use | Nobody measured anything. The figures per vehicle type are in `api/energy.py`; only the boda one rests on published measurements |

Operations, **Electricity**, **Show on map** replays a trip: position, speed, battery, temperature at each moment.
Without a tracker the trail comes from the driver's phone, during rides only, and has gaps when the app is not on screen.
Trails are deleted after `TELEMETRY_DAYS` (90); trip totals stay. They are not sent to Grafana.

A tracker sends what China's GB 17761-2024 asks of e-bikes, at least every 30 seconds while switched on.
Create its key under **Battery**. Every value but `at` is optional; positive `current` leaves the battery.
Readings kept while offline can be sent later, up to 7 days: the trip is then worked out again.

```bash
curl -X POST https://<your API>/api/telemetry/ -H "X-Device-Key: <key>" -H "Content-Type: application/json" -d '{"readings": [
  {"at": "2027-01-02T09:00:00+03:00", "lat": -6.1786, "lon": 35.7473, "speed_kmh": 31, "battery_percent": 76,
   "voltage": 72.4, "current": 18.5, "battery_temp_c": 38, "cell_min_v": 3.61, "cell_max_v": 3.64}]}'
```

`ELECTRICITY_TZS_PER_KWH` (default 350, an assumption) is the price per unit. Set it to what you pay.

## How it works

- **Prices cannot be tampered with.** `/api/estimate/` stores a quote; booking sends only the quote's id.
- **Two drivers cannot take one ride.** Accepting is a single conditional `UPDATE`; the second driver gets a 409.
- **MQTT carries signals, not data.** Messages say "something changed" and clients re-read the API with their own token, so phone numbers and locations never reach the broker. Without MQTT the app polls.
- **The wallet is an append-only ledger.** A balance is the sum of its rows.
- **Offline fallbacks.** If the routing or search service is down, distance falls back to an estimate and search to a built-in list.

Rules live in `django-backend/api/services.py`, prices in `api/pricing.py`, tests in `api/tests.py`.

```bash
cd django-backend && venv/bin/python manage.py test api
```

## Not connected yet

- M-Pesa, Mixx and Airtel Money are choices only: no payment provider is called. Wallet top-up is a sandbox.
- Phone numbers are not verified by SMS.
- Maps use the public OpenStreetMap, OSRM and Nominatim servers, which are for light use. Set `OSRM_URL` and `NOMINATIM_URL` to your own for real traffic.

## Deploying

Backend: `SECRET_KEY`, `DEBUG=False`, `DATABASE_URL`, `MQTT_BROKER`, `MQTT_PORT`; run `manage.py migrate` on each release.

Moving to another PostgreSQL, such as Neon or Supabase: stop the API so no ride is lost, run `./move_database.sh` (needs Docker; it asks
for both addresses), then set `DATABASE_URL` to the new one. It refuses a target that already has tables, only reads the old database,
compares every table's row count and keeps the dump in `~/twendego-backups`. On Neon copy the address with
**Connection pooling** off; on Supabase take the **Session pooler** one. `./move_database.sh --backup` only saves a dump.

Neon's free plan counts the hours the database is awake. `/metrics` therefore reads it only after something changed, or once an hour.
For the first operations login set `ADMIN_USERNAME` and `ADMIN_PASSWORD`, then run `manage.py create_admin` after `migrate`.
It creates the account once and never changes an existing one.
`DISPATCH_RADIUS_KM` limits how far away a driver may be to get a request; the default, 0, is any distance.
`DEMO_MODE=true` enables the open demo logins, **including operations**, so use it only on a throwaway database.
Front end: `VITE_API_URL` and `VITE_MQTT_URL` (`wss://`).
