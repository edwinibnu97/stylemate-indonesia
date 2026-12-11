// StyleMate Indonesia — browser code (no API key here; the server calls Clothsy).
const $ = (s) => document.querySelector(s);
let garments = [];
let selectedGarment = null;
let photoBlob = null; // downscaled JPEG ready to upload
let photoDataUrl = '';

async function loadGarments() {
  const res = await fetch('/api/garments');
  const data = await res.json();
  garments = data.garments || [];
  const grid = $('#garment-grid');
  grid.innerHTML = '';
  garments.forEach((g) => {
    const btn = document.createElement('button');
    btn.className = 'garment-card';
    btn.type = 'button';
    btn.dataset.id = g.id;
    btn.innerHTML = `<img src="/garments/${g.file}" alt="${g.name}"><div class="g-body"><h3>${g.name}</h3><p>${g.desc}</p></div>`;
    btn.addEventListener('click', () => selectGarment(g.id));
    grid.appendChild(btn);
  });
}

function selectGarment(id) {
  selectedGarment = id;
  document.querySelectorAll('.garment-card').forEach((el) => {
    el.classList.toggle('selected', el.dataset.id === id);
  });
  updateButton();
}

function updateButton() {
  $('#tryon-btn').disabled = !(photoBlob && selectedGarment && $('#consent').checked);
}

// Downscale the photo in the browser (max 1600px, JPEG 0.85) so uploads stay
// small and fast, and camera metadata (e.g. GPS) is dropped before sending.
function processPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) return reject(new Error('could not process photo'));
        photoDataUrl = canvas.toDataURL('image/jpeg', 0.85);
        resolve(blob);
      }, 'image/jpeg', 0.85);
    };
    img.onerror = () => reject(new Error('could not read photo'));
    img.src = URL.createObjectURL(file);
  });
}

$('#photo-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  setStatus('');
  try {
    photoBlob = await processPhoto(file);
    const prev = $('#photo-preview');
    prev.src = photoDataUrl;
    prev.hidden = false;
    $('#photo-preview-text').hidden = true;
  } catch (err) {
    setStatus('Could not read that photo. Please try a JPEG or PNG.', true);
    photoBlob = null;
  }
  updateButton();
});

$('#consent').addEventListener('change', updateButton);

function setStatus(msg, isError) {
  const el = $('#status');
  el.textContent = msg;
  el.classList.toggle('error', !!isError);
}

$('#tryon-btn').addEventListener('click', async () => {
  if (!photoBlob || !selectedGarment) return;
  const btn = $('#tryon-btn');
  btn.disabled = true;
  $('#progress').hidden = false;
  setStatus('Uploading your photo and starting the try-on…');
  try {
    const form = new FormData();
    form.append('photo', photoBlob, 'person.jpg');
    form.append('garment', selectedGarment);
    form.append('consent', 'true');
    const res = await fetch('/api/tryon', { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || `server error (${res.status})`);
    const g = garments.find((x) => x.id === data.garment);
    $('#result-before').src = photoDataUrl;
    $('#result-after').src = data.resultUrl;
    $('#result-garment-name').textContent = g ? g.name : data.garment;
    $('#result-meta').textContent = `Done in ${(data.elapsedMs / 1000).toFixed(0)}s · 1 Clothsy credit used · Try-on ID ${data.tryonId.slice(0, 8)}…`;
    const dl = $('#download-btn');
    dl.href = data.resultUrl;
    $('#result').hidden = false;
    addToHistory(data.resultUrl, g ? g.name : '');
    setStatus('Done! Here you are wearing it.');
    $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    setStatus('Try-on failed: ' + err.message, true);
  } finally {
    $('#progress').hidden = true;
    btn.disabled = false;
    updateButton();
  }
});

function addToHistory(url, name) {
  $('#history').hidden = false;
  const grid = $('#history-grid');
  const img = document.createElement('img');
  img.src = url;
  img.alt = name || 'Try-on result';
  img.title = name || '';
  grid.prepend(img);
}

loadGarments();
