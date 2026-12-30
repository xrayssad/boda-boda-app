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
| Wallet, tips, ratings, receipts, book again | Wallet with commission ledger | |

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
For the first operations login set `ADMIN_USERNAME` and `ADMIN_PASSWORD`, then run `manage.py create_admin` after `migrate`.
It creates the account once and never changes an existing one.
`DISPATCH_RADIUS_KM` limits how far away a driver may be to get a request; the default, 0, is any distance.
`DEMO_MODE=true` enables the open demo logins, **including operations**, so use it only on a throwaway database.
Front end: `VITE_API_URL` and `VITE_MQTT_URL` (`wss://`).
