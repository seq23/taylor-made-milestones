// iPhone photos just work: a HEIC/HEIF picture is turned into a JPEG in the browser before it is sent, so the
// server and the card printer only ever get a JPEG. The decoder (vendor/libheif-bundle.js, libheif-js 1.23.7, LGPL-3.0, no CDN) is loaded
// only when a HEIC is actually chosen. The server still checks the real bytes of whatever arrives.
(function () {
  const READY = 'Getting your iPhone photo ready\u2026';
  const FAIL = 'We couldn\u2019t open that iPhone photo. Please choose a JPG or PNG copy of it instead.';
  const BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heim', 'heis'];
  let loading = null;

  async function isHeic(file) { // by the real bytes (ftyp brand), never the name or the type the phone claims
    try {
      const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      return b.length >= 12 && String.fromCharCode(...b.slice(4, 8)) === 'ftyp' && BRANDS.includes(String.fromCharCode(...b.slice(8, 12)));
    } catch { return false; }
  }
  function load() {
    if (window.libheif) return Promise.resolve();
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const s = document.createElement('script'); s.src = '/js/vendor/libheif-bundle.js';
        s.onload = () => (window.libheif ? resolve() : reject(new Error('decoder missing')));
        s.onerror = () => reject(new Error('decoder did not load'));
        document.head.append(s);
      }).catch((e) => { loading = null; throw e; });
    }
    return loading;
  }
  // libheif applies the photo's own turn (irot/mirror) when it decodes, so the JPEG is upright, as the phone shows it.
  async function toJpeg(file) {
    const lib = typeof window.libheif === 'function' ? await window.libheif() : window.libheif;
    const img = new lib.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()))[0];
    const w = img.get_width(), h = img.get_height();
    if (!w || !h || w * h > 16000000) throw new Error('size'); // phones cannot draw a bigger canvas
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    const data = ctx.createImageData(w, h);
    await new Promise((res, rej) => img.display(data, (d) => (d ? res() : rej(new Error('decode')))));
    ctx.putImageData(data, 0, 0);
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
    if (!blob || !blob.size) throw new Error('empty');
    return blob;
  }
  // Resolves { file } (the JPEG, or the untouched file when it is not a HEIC) or { error } in plain words.
  async function prepare(file, say) {
    if (!(await isHeic(file))) return { file };
    if (say) say(READY);
    try {
      await load();
      const out = await toJpeg(file);
      const name = String(file.name || 'photo').replace(/\.(heic|heif)$/i, '') + '.jpg';
      return { file: new File([out], name, { type: 'image/jpeg', lastModified: Date.now() }) };
    } catch { return { error: FAIL }; }
  }

  // Plain file inputs (the admin pages, and any form not run by upload.js): swap the chosen HEIC for its JPEG.
  function wire(input) {
    if (input.dataset.heicWired || input.closest('[data-upload]')) return;
    input.dataset.heicWired = '1';
    const note = document.createElement('p'); note.className = 'help'; note.setAttribute('role', 'status'); note.hidden = true;
    input.insertAdjacentElement('afterend', note);
    const form = input.form; let busy = 0;
    if (form) form.addEventListener('submit', (e) => { if (busy) { e.preventDefault(); note.hidden = false; } });
    input.addEventListener('change', async () => {
      const files = [...input.files]; if (!files.length) return;
      busy++; const out = new DataTransfer(); let bad = '';
      for (const f of files) {
        const r = await prepare(f, (m) => { note.hidden = false; note.className = 'help'; note.textContent = m; });
        if (r.error) { bad = r.error; break; }
        out.items.add(r.file);
      }
      busy--;
      if (bad) { input.value = ''; note.hidden = false; note.className = 'err'; note.textContent = bad; return; }
      input.files = out.files; note.hidden = true; note.textContent = '';
    });
  }
  window.TMMHeic = { isHeic, prepare, READY, FAIL };
  const run = () => document.querySelectorAll('input[type=file]').forEach(wire);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
