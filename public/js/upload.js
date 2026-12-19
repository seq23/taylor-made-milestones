// Photo upload: one file per request, progress bar, remove button. The server re-checks type, size and counts.
(function () {
  const box = document.querySelector('[data-upload]');
  if (!box) return;
  const input = box.querySelector('input[type=file]');
  const list = box.querySelector('.photos');
  const status = box.querySelector('[data-status]');
  const form = box.closest('form');
  const kind = box.dataset.kind || 'photo';
  const cardId = box.dataset.card || '';
  const say = (m, bad) => { status.textContent = m; status.className = bad ? 'err' : 'help'; };
  let draft = form.elements.draft.value, token = form.elements.token.value;

  async function ensureDraft() {
    if (draft && token) return true;
    const r = await fetch('/api/draft', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ item: box.dataset.item }) });
    if (!r.ok) { say('We couldn\u2019t start your order. Please reload and try again.', true); return false; }
    const j = await r.json(); draft = j.draft; token = j.token;
    form.elements.draft.value = draft; form.elements.token.value = token; return true;
  }
  function tile(id, name, warn) {
    const d = document.createElement('div'); d.className = 'ph'; d.dataset.id = id;
    const img = document.createElement('img'); img.alt = 'Photo ' + name; img.src = `/api/photo/${draft}/${id}?t=${encodeURIComponent(token)}`;
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', 'Remove photo ' + name); b.textContent = '\u00d7';
    b.addEventListener('click', async () => {
      const r = await fetch('/api/upload/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draft, token, file: id }) });
      if (r.ok) { d.remove(); say(''); } else say('That photo couldn\u2019t be removed. Please try again.', true);
    });
    d.append(img, b);
    if (warn) { const w = document.createElement('span'); w.className = 'warn'; w.textContent = 'Small photo: it may print soft'; d.append(w); }
    return d;
  }
  box.querySelectorAll('.ph').forEach((el) => {
    const b = el.querySelector('button'); const id = el.dataset.id;
    b.addEventListener('click', async () => {
      const r = await fetch('/api/upload/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ draft, token, file: id }) });
      if (r.ok) el.remove(); else say('That photo couldn\u2019t be removed. Please try again.', true);
    });
  });
  input.addEventListener('change', async () => {
    const files = [...input.files]; input.value = '';
    if (!files.length || !(await ensureDraft())) return;
    for (let f of files) {
      if (window.TMMHeic) { // an iPhone HEIC becomes a JPEG here; if it cannot, say so and send nothing
        const p = await window.TMMHeic.prepare(f, say);
        if (p.error) { say(p.error, true); break; }
        f = p.file;
      }
      say('Sending ' + f.name + '\u2026');
      const fd = new FormData(); fd.append('draft', draft); fd.append('token', token); fd.append('kind', kind); fd.append('card', cardId); fd.append('file', f);
      const j = await new Promise((resolve) => {
        const x = new XMLHttpRequest(); x.open('POST', '/api/upload');
        x.upload.onprogress = (e) => { if (e.lengthComputable) say(`Sending ${f.name}: ${Math.round(100 * e.loaded / e.total)}%`); };
        x.onload = () => { try { resolve({ status: x.status, ...JSON.parse(x.responseText) }); } catch { resolve({ status: x.status, error: 'Something went wrong.' }); } };
        x.onerror = () => resolve({ error: 'The connection dropped. Please try that photo again.' });
        x.send(fd);
      });
      if (j.ok) { list.append(tile(j.id, j.filename, j.lowRes)); say(''); } else { say(j.error || 'That photo wasn\u2019t accepted.', true); break; }
    }
  });
})();
