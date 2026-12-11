// StyleMate Indonesia — server (Node.js, zero dependencies)
// Virtual try-on for Indonesian fashion, powered by the Clothsy AI try-on API.
// The Clothsy API key NEVER leaves this server: it is read from the
// CLOTHSY_API_KEY env var, or from the local credentials file
// (../research_notes/hackthefashion-2026/.credentials/clothsy.json).
// The browser only ever talks to this server.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const RESULTS_DIR = path.join(__dirname, 'results');
const GARMENTS_DIR = path.join(PUBLIC_DIR, 'garments');
const CLOTHSY_BASE = 'https://api.clothsyai.fabricvton.com/api/v1';
const MAX_PHOTO_BYTES = 4 * 1024 * 1024; // Clothsy limit per image
const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 120000;

fs.mkdirSync(RESULTS_DIR, { recursive: true });

// ---------------------------------------------------------------- key
function loadApiKey() {
  if (process.env.CLOTHSY_API_KEY) return process.env.CLOTHSY_API_KEY.trim();
  const candidates = [
    path.join(__dirname, '..', 'research_notes', 'hackthefashion-2026', '.credentials', 'clothsy.json'),
    path.join(process.env.HOME || '', 'workspace', 'research_notes', 'hackthefashion-2026', '.credentials', 'clothsy.json'),
  ];
  for (const p of candidates) {
    try {
      const data = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (data.api_key) return String(data.api_key).trim();
    } catch { /* try next */ }
  }
  return '';
}
const API_KEY = loadApiKey();
if (!API_KEY) {
  console.error('ERROR: Clothsy API key not found. Set CLOTHSY_API_KEY or place the credentials file at ../research_notes/hackthefashion-2026/.credentials/clothsy.json');
  process.exit(1);
}

// ---------------------------------------------------------------- catalog
const GARMENTS = [
  { id: 'batik-parang', name: 'Batik Parang Shirt', desc: 'Classic brown & cream parang batik, long sleeves. Men.', file: 'batik-parang.jpg', title: 'Batik parang shirt' },
  { id: 'kebaya-putih', name: 'Kebaya Putih', desc: 'White lace kebaya with floral embroidery. Women.', file: 'kebaya-putih.jpg', title: 'White lace kebaya blouse' },
  { id: 'dress-mega-mendung', name: 'Dress Mega Mendung', desc: 'Blue mega mendung batik midi dress. Women.', file: 'dress-mega-mendung.jpg', title: 'Blue mega mendung batik dress' },
  { id: 'lurik-indigo', name: 'Kemeja Lurik Indigo', desc: 'Indigo lurik striped woven shirt, short sleeves. Men.', file: 'lurik-indigo.jpg', title: 'Indigo lurik striped shirt' },
];
const GARMENT_BY_ID = Object.fromEntries(GARMENTS.map((g) => [g.id, g]));

// ---------------------------------------------------------------- clothsy
async function clothsyUpload(buffer, filename, contentType) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: contentType }), filename);
  const res = await fetch(`${CLOTHSY_BASE}/images`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}` },
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`upload failed (${res.status} ${data.code || 'unknown'})`);
  return data.id;
}

async function clothsyCreateTryon(personImageId, garmentImageId, title) {
  const res = await fetch(`${CLOTHSY_BASE}/tryons`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      'Idempotency-Key': crypto.randomUUID(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ personImageId, garmentImageId, title, consent: true }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`try-on failed (${res.status} ${data.code || 'unknown'})`);
  return data; // { id, status: 'pending', pollUrl }
}

async function clothsyPoll(tryonId) {
  const started = Date.now();
  while (Date.now() - started < POLL_TIMEOUT_MS) {
    const res = await fetch(`${CLOTHSY_BASE}/tryons/${tryonId}`, {
      headers: { Authorization: `Bearer ${API_KEY}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`poll failed (${res.status} ${data.code || 'unknown'})`);
    if (data.status === 'success') return data;
    if (data.status === 'failed') throw new Error('try-on failed on the Clothsy side (credit refunded automatically)');
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  throw new Error('try-on timed out after 120s');
}

// ---------------------------------------------------------------- multipart
function parseMultipart(body, boundary) {
  const parts = [];
  const sep = Buffer.from(`--${boundary}`);
  let start = body.indexOf(sep);
  while (start !== -1) {
    const next = body.indexOf(sep, start + sep.length);
    if (next === -1) break;
    const chunk = body.subarray(start + sep.length, next);
    const headerEnd = chunk.indexOf('\r\n\r\n');
    if (headerEnd !== -1) {
      const headers = chunk.subarray(0, headerEnd).toString('utf8');
      let data = chunk.subarray(headerEnd + 4);
      if (data.length >= 2 && data[data.length - 2] === 13 && data[data.length - 1] === 10) {
        data = data.subarray(0, data.length - 2);
      }
      const nameMatch = headers.match(/name="([^"]+)"/);
      const fileMatch = headers.match(/filename="([^"]*)"/);
      const typeMatch = headers.match(/Content-Type:\s*([^\r\n]+)/i);
      parts.push({
        name: nameMatch ? nameMatch[1] : '',
        filename: fileMatch ? fileMatch[1] : '',
        contentType: typeMatch ? typeMatch[1].trim() : '',
        data,
      });
    }
    start = next;
  }
  return parts;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > 6 * 1024 * 1024) { reject(new Error('request too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// ---------------------------------------------------------------- helpers
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function sendFile(res, filePath, contentType) {
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': data.length });
    res.end(data);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };

function safeJoin(dir, name) {
  const p = path.join(dir, name);
  return p.startsWith(dir) ? p : null;
}

let lastTryonAt = 0;

// ---------------------------------------------------------------- server
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/') return sendFile(res, path.join(PUBLIC_DIR, 'index.html'), MIME['.html']);
    if (req.method === 'GET' && pathname === '/style.css') return sendFile(res, path.join(PUBLIC_DIR, 'style.css'), MIME['.css']);
    if (req.method === 'GET' && pathname === '/app.js') return sendFile(res, path.join(PUBLIC_DIR, 'app.js'), MIME['.js']);
    if (req.method === 'GET' && pathname === '/api/garments') return sendJson(res, 200, { garments: GARMENTS });
    if (req.method === 'GET' && pathname === '/api/health') return sendJson(res, 200, { ok: true, garments: GARMENTS.length });
    if (req.method === 'GET' && pathname.startsWith('/garments/')) {
      const f = safeJoin(GARMENTS_DIR, decodeURIComponent(pathname.slice('/garments/'.length)));
      if (!f) { res.writeHead(400); return res.end('bad path'); }
      return sendFile(res, f, MIME[path.extname(f)] || 'application/octet-stream');
    }
    if (req.method === 'GET' && pathname.startsWith('/results/')) {
      const f = safeJoin(RESULTS_DIR, decodeURIComponent(pathname.slice('/results/'.length)));
      if (!f) { res.writeHead(400); return res.end('bad path'); }
      return sendFile(res, f, MIME[path.extname(f)] || 'application/octet-stream');
    }

    if (req.method === 'POST' && pathname === '/api/tryon') {
      const ct = req.headers['content-type'] || '';
      const m = ct.match(/multipart\/form-data;\s*boundary=(.+)/);
      if (!m) return sendJson(res, 400, { ok: false, error: 'expected multipart form data' });
      const body = await readBody(req);
      const parts = parseMultipart(body, m[1].replace(/"/g, ''));
      const fields = {};
      let photo = null;
      for (const p of parts) {
        if (p.filename) photo = p;
        else fields[p.name] = p.data.toString('utf8');
      }
      if (fields.consent !== 'true' && fields.consent !== 'on') {
        return sendJson(res, 400, { ok: false, error: 'consent is required: the person in the photo must be an adult who agreed to the try-on' });
      }
      const garment = GARMENT_BY_ID[fields.garment];
      if (!garment) return sendJson(res, 400, { ok: false, error: 'unknown garment' });
      if (!photo || photo.data.length === 0) return sendJson(res, 400, { ok: false, error: 'no photo uploaded' });
      if (photo.data.length > MAX_PHOTO_BYTES) return sendJson(res, 413, { ok: false, error: 'photo is larger than 4 MB' });
      const isJpeg = photo.data[0] === 0xff && photo.data[1] === 0xd8;
      const isPng = photo.data[0] === 0x89 && photo.data[1] === 0x50;
      if (!isJpeg && !isPng) return sendJson(res, 400, { ok: false, error: 'photo must be a JPEG or PNG' });
      const contentType = isJpeg ? 'image/jpeg' : 'image/png';

      // 12 try-ons/minute per account — keep a small gap between calls.
      const now = Date.now();
      const wait = 5000 - (now - lastTryonAt);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));

      const t0 = Date.now();
      const personId = await clothsyUpload(photo.data, 'person.jpg', contentType);
      const garmentBuf = fs.readFileSync(path.join(GARMENTS_DIR, garment.file));
      const garmentId = await clothsyUpload(garmentBuf, garment.file, 'image/jpeg');
      const created = await clothsyCreateTryon(personId, garmentId, garment.title);
      lastTryonAt = Date.now();
      const done = await clothsyPoll(created.id);

      // Download the result so it stays available after Clothsy's 24h link expires.
      const imgRes = await fetch(done.resultUrl);
      if (!imgRes.ok) throw new Error('could not download the try-on result');
      const imgBuf = Buffer.from(await imgRes.arrayBuffer());
      const fileName = `${created.id}.jpg`;
      fs.writeFileSync(path.join(RESULTS_DIR, fileName), imgBuf);

      return sendJson(res, 200, {
        ok: true,
        tryonId: created.id,
        resultUrl: `/results/${fileName}`,
        garment: garment.id,
        elapsedMs: Date.now() - t0,
        creditsUsed: 1,
      });
    }

    res.writeHead(404);
    res.end('not found');
  } catch (err) {
    console.error('error:', err.message);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: err.message || 'server error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`StyleMate Indonesia running at http://${HOST}:${PORT}`);
  console.log(`Garments: ${GARMENTS.length} — API key loaded: ${API_KEY ? 'yes' : 'no'}`);
});
