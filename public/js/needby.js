// Tells the buyer, as soon as they pick a date, whether we can make it. The server decides again when they continue.
(function () {
  const d = document.querySelector('[data-needby]'); if (!d) return;
  const out = document.querySelector('[data-needby-msg]'); const lead = d.dataset.item;
  d.addEventListener('change', async () => {
    if (!d.value) { out.textContent = ''; return; }
    const r = await fetch(`/api/needby?item=${encodeURIComponent(lead)}&date=${encodeURIComponent(d.value)}`);
    if (!r.ok) return; const j = await r.json();
    out.textContent = j.message; out.className = j.ok ? 'help' : 'err';
  });
})();
