# Casa

A private home search dashboard for tracking properties you're considering buying. Two-user session auth, Leaflet map, Claude-powered listing extraction and inspection analysis.

## Local Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env
# Edit .env and fill in all values

# 3. Start the server
npm start
# Visit http://localhost:3000
```

## Environment Variables

| Variable | Description |
|---|---|
| `ANTHROPIC_API_KEY` | Your Anthropic API key |
| `SESSION_SECRET` | Long random string for session signing |
| `USER1_USERNAME` | First user's login name |
| `USER1_PASSWORD` | First user's password |
| `USER2_USERNAME` | Second user's login name |
| `USER2_PASSWORD` | Second user's password |
| `PORT` | Server port (default: 3000) |
| `DB_PATH` | Path to SQLite database file (default: ./casa.db) |
| `UPLOADS_PATH` | Directory for uploaded PDFs (default: ./uploads) |

## Deploying to Render

1. Push repo to GitHub
2. In Render dashboard: **New → Web Service** → connect your repo
3. Set **Build Command**: `npm install`
4. Set **Start Command**: `node server.js`
5. Add all environment variables from `.env.example` in the Render dashboard
6. Add a **Render Disk** (persistent volume):
   - Mount path: `/data`
   - Set `DB_PATH=/data/casa.db`
   - Set `UPLOADS_PATH=/data/uploads`
   - This ensures the SQLite database and uploaded PDFs survive deploys

> **Note:** Inspection PDF analysis via Claude can take 30–60 seconds. Render's free tier has a 30-second request timeout. The **$7/mo Starter** instance removes this limit and is recommended if you plan to use inspection uploads.

## Features

- **Map view** — Leaflet + OpenStreetMap, color-coded markers by status
- **Property tracking** — status pipeline from New → Toured → Offer Prep → Offer In → Escrow → Passed
- **Listing fetch** — Claude searches the web and extracts listing data from a URL or address
- **Buyer checklist** — Claude generates 20–35 tailored questions for each property
- **Inspection analysis** — Upload a PDF inspection report; Claude extracts and categorizes all issues
- **Unit details** — Free-form key/value pairs per property (ADU info, parking, HOA, etc.)
- **Pricing tracker** — Track list price vs. your target offer price with live difference calculation
