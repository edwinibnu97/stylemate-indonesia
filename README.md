# StyleMate Indonesia

**Try batik, kebaya & lurik on yourself — before you buy.**

StyleMate Indonesia is a virtual fitting room for Indonesian fashion, built for
[HackTheFashion Global'26](https://hackthefashion-global-26.devpost.com/)
(Virtual Try-On Innovation track). Upload a photo of yourself, pick a garment
from the launch collection, and the Clothsy AI try-on API returns a realistic
image of you wearing it.

## Why this matters

Online fashion shopping in Indonesia is guesswork: shoppers can't tell how a
piece will look on them, and brands absorb the cost of returns. Heritage
textiles like batik, kebaya and lurik suffer most — a flat product photo can't
show how the pattern falls on a real body. StyleMate gives every shopper a
fitting room and every local brand (UMKM) a storefront that lets customers try
before they buy.

## How it works

1. Upload a clear, full-length photo of yourself (adults only, with consent).
2. Pick a garment — Batik Parang shirt, Kebaya Putih, Dress Mega Mendung, or
   Kemeja Lurik Indigo.
3. Tap **Try it on**. The server uploads your photo to Clothsy, starts a
   try-on, polls until it is ready, and shows the before/after result.
4. Download the result. Your session history stays on the page.

The browser never sees the Clothsy API key: all Clothsy calls happen
server-side. Photos are downscaled in the browser before upload (camera
metadata is dropped), and results are downloaded to the server so they stay
available after Clothsy's 24-hour result link expires.

## Tech

- Node.js (v18+) with **zero dependencies** — only built-in `http`, `fs`,
  `crypto` and global `fetch`/`FormData`.
- Clothsy AI try-on API: `POST /images` → `POST /tryons` → poll
  `GET /tryons/{id}` → `resultUrl`. One finished try-on costs 1 credit;
  failed try-ons are refunded automatically.

## Run it

```bash
# 1. Set the API key (get one from the Clothsy AI platform / Developer API).
export CLOTHSY_API_KEY=clothsy_live_...

# 2. Start the server (default http://127.0.0.1:3000).
node server.js
#    or: PORT=8080 node server.js
```

Without `CLOTHSY_API_KEY` the server looks for the credentials file at
`../research_notes/hackthefashion-2026/.credentials/clothsy.json`
(never committed — see `.gitignore`).

## API (server)

| Endpoint | Description |
|---|---|
| `GET /` | The app |
| `GET /api/garments` | Garment catalog (JSON) |
| `GET /api/health` | Health check |
| `POST /api/tryon` | Multipart: `photo` (JPEG/PNG ≤ 4 MB), `garment` (id), `consent=true` → `{ ok, tryonId, resultUrl, elapsedMs, creditsUsed }` |
| `GET /results/<id>.jpg` | A finished try-on result |
| `GET /garments/<file>` | Catalog images |

## Privacy & consent

- Try-ons only run on photos of adults who agreed to it (consent checkbox is
  mandatory, and the API itself requires `consent: true`).
- Photos are sent to the Clothsy AI virtual try-on service to generate the
  result; Clothsy deletes uploaded files automatically (at most 35 days).
- Results are AI-generated images and are labelled as such in the app.

## Project status

Built 11 Dec 2026 for HackTheFashion Global'26. Submission deadline:
31 Dec 2026 23:45 UTC (1 Jan 2027 06:45 WIB).

## License

MIT — see `LICENSE`.
