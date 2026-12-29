# Beyond AgriTech — Poultry Farm Management App

A clean, practical poultry management web application with **Worker**, **Supervisor**, and **Owner** logins, support for **N number of sheds**, daily logging, vaccine scheduling, and farm analytics.

## Features

- **3 Role-Based Logins**
  - **Worker**: Simple mobile-friendly daily upload (feed used, feed type, good/broken eggs, mortality, vaccination done, notes), upcoming vaccine alerts for assigned sheds, and submission history with edit support for pending/flagged logs.
  - **Supervisor**: Daily operations board across all N sheds (shows `Missing`, `Pending Review`, `Needs Fix`, `Approved`), review queue (approve, flag with note, or edit & approve), quick log entry on behalf of any shed, and vaccine tracker.
  - **Owner**: Full analytics dashboard (KPIs, daily egg production, feed usage, lay rate %, shed-by-shed comparison, vaccine compliance), vaccine scheduler (by specific date or target flock age in days across one or multiple sheds), shed/flock management (add/edit/archive N sheds and assign workers), full log history with CSV export, and user/login management.
- **Zero External Database Setup**: Uses Node.js built-in SQLite (`node:sqlite`) stored locally at `data/poultry.db`. Seeded automatically on first start with 4 sheds and 30 days of sample records.

## Demo Accounts

| Role | Email | Password |
|------|-------|----------|
| Owner | `owner@farm.local` | `owner123` |
| Supervisor | `supervisor@farm.local` | `supervisor123` |
| Worker (Shed A & B) | `worker1@farm.local` | `worker123` |
| Worker (Shed C & D) | `worker2@farm.local` | `worker123` |

## Running Locally

```bash
npm install
npm run dev
```

- Web app: `http://localhost:5173`
- API server: `http://127.0.0.1:3001`

Production build:

```bash
npm run build
npm start
```

## Deploying to Railway

This project includes `Dockerfile`, `.dockerignore`, and `railway.json` ready for Railway with persistent SQLite and photo storage.

1. Push this repository to GitHub.
2. In [Railway](https://railway.com/), click **New Project → Deploy from GitHub Repo** and select this repo.
3. Open your service → **Volumes → Add Volume** and set the mount path to `/app/data`. *(Keeps `poultry.db` and uploaded photos persistent across redeploys.)*
4. *(Optional, for client demo only)* Under **Variables**, add `VITE_SHOW_DEMO_LOGINS=true` so demo logins appear on the sign-in screen. Remove it and redeploy before live farm use.
5. Under **Settings → Networking**, click **Generate Domain** to get your HTTPS link.

Environment defaults in production (`Dockerfile`):
- `NODE_ENV=production`
- `COOKIE_SECURE=true` (HTTPS session cookies)
- `DATA_DIR=/app/data` (SQLite DB + `/app/data/uploads` photos)
- `PORT` (automatically provided by Railway)
