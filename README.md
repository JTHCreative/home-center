# Home Center

A Raspberry Pi touchscreen dashboard — a single-page React app built for a 1080p
display running Chromium in kiosk mode. Every control is tap-friendly with large
touch targets and no hover-only interactions.

## Features

- **Home** — a customizable dashboard summarizing the day, landing page of the
  app. Pick which modules to show/hide, drag to reorder them, add more from the
  customize screen, and configure each one in place: favorite Smart Home
  controls, a chosen Stocks/Crypto watchlist with live quotes, today's planned
  meals (breakfast/lunch/dinner, with who's providing each), a **Shopping** list
  with optional "buy by" dates, current **Weather** for any number of locations
  (via Open-Meteo — free, no API key, now with a 5-day forecast), a **Spotify**
  player (paste a playlist/album/track link — embed previews by default, or
  full-track playback with a Premium login, including casting to any Spotify
  Connect device), a chosen Goals list (interactive), today's
  calendar events, and **Traffic** routes showing live drive time with current
  traffic from Google (set a start + destination, optionally forcing a specific
  route through "via" waypoints; add as many routes as you like). To keep API usage minimal, Traffic only polls during
  configurable time-of-day windows (default 6–8am and 4–6pm — set your own
  start/end times in the module's customize menu), every 5 minutes, and only
  while the dashboard tab is
  visible. Layout and per-module settings persist via Firestore like the rest of
  the app.
- **Smart Home** — light toggles with brightness sliders by room, TV/media
  controls (power, volume, input), and a smart-plug on/off card grid. Uses mock
  state today; structured so Home Assistant calls can be swapped in later (see
  the controller helpers in `src/pages/SmartHome.jsx`).
- **Investments** — portfolio value + daily P&L, holdings with price,
  % change, and a per-asset sparkline. Separate Stocks / Crypto tabs. Live data
  from the [Finnhub API](https://finnhub.io/) when a key is set, mock data
  otherwise.
- **Calendar** — Month / Week / Day views (weeks start Sunday), tap any slot to
  add an event, color-coded categories, today always highlighted.
- **Meals** — split into tabbed subpages (Schedule / Household / Meals /
  Groceries) so each fits without scrolling on a touchscreen. *Schedule* is the
  weekly planner grid (Sun–Sat × Breakfast/Lunch/Dinner) with a week navigator
  and color-coded slots; members can be assigned per meal as providers
  (cooking/bringing) or guests (eating). *Household* gives each member their own
  card listing the meals/takeout they like to make or order. *Meals* is the
  recipe/takeout library, and *Groceries* is the per-week auto-generated,
  checkable grocery list.
- **Goals** — color-coded lists tracked by week (weeks start Sunday), browsable
  with a week navigator. Each goal is a checkbox, tally boxes, or a sub-item
  checklist. A completion summary ring sits atop each list.

All data (goals, meals, events, smart-home state, watchlists) is stored in
**Cloud Firestore**, so it's shared live across every browser/device pointed at
the same Firebase project — edits on one screen show up on the others. A
`localStorage` cache mirrors everything for instant loads and offline use, then
syncs back when the connection returns.

### Firestore setup

State lives in one document per key under an `appState` collection (the value is
stored as a JSON string). The web SDK config is in `src/lib/firebase.js`. Because
the app has no user auth, the project's **Firestore security rules** must allow
reading/writing that collection, e.g.:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /appState/{doc} {
      allow read, write: if true;
    }
  }
}
```

> ⚠️ These rules are open to anyone with the project config. Fine for a private
> household dashboard on a trusted network; add Firebase Auth and tighten the
> rules if you expose it publicly.

## Importing goals from a photo

Snap a photo of the goals whiteboard and have Claude Code fill in the Goals
page: start a session, attach the photo, and run the `/goals-from-photo` skill
(`.claude/skills/goals-from-photo/`). Claude transcribes the board, shows you a
dry run, and on your OK merges it into Firestore — every screen picks it up live
via `onSnapshot`, with no rebuild or deploy.

Empty boxes after a goal are its tally count (`Run 1 Mile - [] [] []` → a 3-box
tally); seven boxes make it a daily goal; no boxes is a plain checkbox; indented
lines become a sub-item checklist.

The merge only ever adds genuinely new goals, so re-photographing a corrected
board is safe. A goal is matched by title anywhere in its list, whatever week it
was stamped to — if it's on the board again, it's the same goal coming round
again. One already showing that week keeps its checks and its position; one last
seen in an earlier week is flipped to repeat weekly (keeping its id and history)
rather than copied — or, with `--fresh`, gets its own copy for that week while
the earlier one is left alone, matching how the whiteboard itself carries a goal
over; and one whose box count changed is adjusted in place so its
progress survives. Nothing is ever deleted — a goal you've finished for good
comes off the board in the app.

The script underneath can be run directly:

```bash
node scripts/import-goals.mjs goals.json --dry-run   # preview
node scripts/import-goals.mjs goals.json             # write
node scripts/import-goals.mjs goals.json --week 2026-08-09
node scripts/import-goals.mjs goals.json --fresh     # roll over as per-week copies
```

It reads/writes the same `appState/goals-sections` document the app uses, so it
needs no credentials beyond the web config in `src/lib/firebase.js`. There's no
undo — preview with `--dry-run` first.

The board's **Upcoming Events** list goes to the Calendar page instead, via
`scripts/import-events.mjs` (same `--dry-run` flow). Categories and household
members are matched by name against what's already stored, and an event already
on the calendar with the same title on the same date is skipped.

## Tech stack

Vite + React + Tailwind CSS, React Router for navigation, and Recharts for
sparklines and the goals summary ring.

## Design tokens

| Token        | Value     |
| ------------ | --------- |
| Background   | `#0D1117` |
| Card surface | `#161B22` |
| Border       | `#30363D` |
| Accent       | `#58A6FF` |
| Gain         | `#39D353` |
| Loss         | `#F85149` |

Fonts: **Inter** for UI, **JetBrains Mono** for numbers and data.

## Getting started

```bash
npm install
cp .env.example .env   # optional: add VITE_FINNHUB_API_KEY for live quotes
npm run dev
```

Open http://localhost:5173.

### Build & preview

```bash
npm run build
npm run preview -- --host
```

## Configuration

- `VITE_FINNHUB_API_KEY` — Finnhub API key for live stock/crypto quotes. Without
  it, the Stocks page renders deterministic demo data.
- `VITE_GOOGLE_MAPS_API_KEY` — Google Maps Platform key for the dashboard Traffic
  module's live drive times (enable the **Routes API** on the key) and its
  embedded route map (also enable the **Maps Embed API** — its usage is free).
  Without the key, the Traffic module shows demo estimates and hides the map.
  Routes requests use the *Compute Routes Essentials* SKU (first 10k calls/month
  free, then $5/1k); with commute-window polling, a handful of routes stay within
  the free tier.
- `VITE_SPOTIFY_CLIENT_ID` — Spotify app Client ID enabling full-track playback in
  the Spotify module (OAuth in a popup + the Web Playback SDK; **Premium**
  required to stream). Create an app at
  [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard),
  using the *Web Playback SDK*, and add your app URL(s) as **Redirect URIs**
  (e.g. `http://127.0.0.1:5173/` for local dev and
  `https://<owner>.github.io/home-center/` for Pages — they must match exactly).
  No client secret is needed (PKCE). Without it, the Spotify module shows the
  embed player (30-second previews unless the kiosk browser is signed in to
  Spotify). Tokens are stored only on the device, never synced.
- Edit holdings in `DEFAULT_PORTFOLIO` (`src/pages/Stocks.jsx`) or override via
  the `home-center:portfolio` localStorage key.

## Hosting on GitHub Pages

This repo ships a workflow (`.github/workflows/deploy.yml`) that builds the app
and deploys it to GitHub Pages on every push to `main`.

1. In the repo, go to **Settings → Pages** and set **Source** to
   **GitHub Actions**.
2. (Optional) Add `VITE_FINNHUB_API_KEY`, `VITE_GOOGLE_MAPS_API_KEY`, and/or
   `VITE_SPOTIFY_CLIENT_ID` repository secrets (**Settings → Secrets and
   variables → Actions**) for live quotes, live traffic, and full Spotify
   playback. The workflow passes them into the build.
   Note: client builds inline these values into the public bundle, so only use
   keys you're comfortable exposing — restrict them (HTTP referrer / API / app
   redirect-URI restrictions) in their respective consoles. (The Spotify Client
   ID is public by design; PKCE means there's no secret to leak.)
3. Push to `main` (or run the workflow manually from the **Actions** tab).

The site publishes to `https://<owner>.github.io/home-center/`. Production
builds use a base path of `/home-center/` to match the project-pages subpath
(routing uses `HashRouter`, so deep links work). If you rename the repo or use a
custom domain, override it: `VITE_BASE=/your-base/ npm run build` (or set the
`VITE_BASE` env var in the workflow).

## Touch input

The app ships its own **on-screen keyboard** (`src/components/VirtualKeyboard.jsx`),
so no OS-level virtual keyboard is needed. Focusing any text field raises a full
QWERTY layout; focusing a number field raises a numeric keypad with large +/−
stepper buttons. Date/time fields use the browser's native picker and the
brightness/volume sliders stay tap-only. This works in any modern browser on any
platform — a Raspberry Pi, a mini PC, or a tablet — because it's all in-app.

## Kiosk mode

Point the app at the built site (or `npm run dev`) and launch the browser
fullscreen. The same app runs on a Raspberry Pi or a mini PC.

**Raspberry Pi / Linux (Chromium):**

```bash
chromium-browser --kiosk --noerrdialogs --disable-infobars \
  --check-for-update-interval=31536000 http://localhost:4173
```

**Mini PC — Windows (Chrome or Edge):**

```bat
chrome.exe  --kiosk --no-first-run --disable-pinch http://localhost:4173
msedge.exe  --kiosk --no-first-run --disable-pinch http://localhost:4173
```

**Mini PC — Linux (Chrome/Chromium):** same flags as the Pi above.

You can point any of these at the GitHub Pages URL instead of a local server.
The app uses a fixed full-height layout with overflow hidden, so it fills the
screen cleanly in kiosk mode. To run a real (non-kiosk) browser fullscreen,
press `F11`.

## Project structure

```
src/
  components/   shared UI (Sidebar, Card, Toggle, Slider, Tabs, Sparkline,
                ProgressRing, Modal, Icons)
  pages/        one file per page (Dashboard, SmartHome, Stocks, Calendar,
                Meals, Goals)
  lib/          firebase (Firestore init), storage (Firestore-backed state
                hook with localStorage cache), finnhub (API client), and
                seeds (default state shared by pages + the dashboard)
scripts/        maintenance scripts run with Node against the live Firestore
                state (import-goals — photo -> Goals page; import-events —
                the board's Upcoming Events -> Calendar page)
```
