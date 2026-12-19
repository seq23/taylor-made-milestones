// "Copy link" buttons: <button data-copy="id-of-a-text-input">. Selects the text first so it can also be copied by hand.
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-copy]'); if (!b) return;
  const el = document.getElementById(b.getAttribute('data-copy')); if (!el) return;
  el.focus(); el.select();
  const done = () => { b.textContent = 'Copied'; };
  if (navigator.clipboard) navigator.clipboard.writeText(el.value).then(done, () => {}); else { try { document.execCommand('copy'); done(); } catch { /* the text is selected for a manual copy */ } }
});
