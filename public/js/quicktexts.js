// Quick texts on the order page: picking a ready-made text fills the box; the box's words (as she edits them) become the Messages link, with the
// customer's number already in. Tapping Open in Messages notes "Texted" on the order (a quiet post; the text itself is never stored or sent by us).
(() => {
  document.querySelectorAll('.qtform').forEach((form) => {
    const pick = form.querySelector('select[name="q"]'), box = form.querySelector('textarea[name="body"]'), open = form.querySelector('[data-qt-open]');
    const phone = form.dataset.phone;
    if (!pick || !box || !open || !phone) return;
    const sync = () => { open.href = `sms:${phone}?&body=${encodeURIComponent(box.value)}`; };
    pick.addEventListener('change', () => { box.value = pick.selectedOptions[0]?.dataset.body || ''; sync(); });
    box.addEventListener('input', sync);
    open.addEventListener('click', () => {
      sync();
      const fd = new FormData(); fd.set('q', pick.value);
      fetch(form.action, { method: 'POST', body: fd, credentials: 'same-origin', keepalive: true }).catch(() => {});
    });
  });
})();
