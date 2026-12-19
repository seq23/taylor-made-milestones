// Print setup (admin): drag on a design's picture to mark a box. The box is kept in millimetres in the number inputs (the form posts those),
// so typing exact numbers works too and moves the box. On the back, the box drawn is the words area or the sign-off spot, by the chosen mode.
(() => {
  const form = document.querySelector('.dz-setup');
  if (!form) return;
  const inputs = (k) => Object.fromEntries(['x', 'y', 'w', 'h'].map((a) => [a, form.querySelector(`input[name="${k}_${a}"]`)]));
  const rect = (k) => form.querySelector(`rect[data-rect="${k}"]`);
  const show = (k) => { const r = rect(k), i = inputs(k); if (!r || !i.x) return; for (const [a, at] of [['x', 'x'], ['y', 'y'], ['w', 'width'], ['h', 'height']]) r.setAttribute(at, Number(i[a].value) || 0); };
  const backKey = () => (form.querySelector('input[name="backMode"]:checked')?.value === 'asis' ? 'sign' : 'words');
  const modes = () => {
    const none = form.querySelector('input[name="photoMode"]:checked')?.value === 'none';
    const p = rect('photo'); if (p) p.classList.toggle('off', none);
    const bk = backKey();
    for (const k of ['words', 'sign']) { const r = rect(k); if (r) r.classList.toggle('off', k !== bk); }
  };
  form.querySelectorAll('input[data-box]').forEach((el) => el.addEventListener('input', () => show(el.dataset.box)));
  form.querySelectorAll('input[name="photoMode"],input[name="backMode"]').forEach((el) => el.addEventListener('change', modes));
  form.querySelectorAll('svg[data-draw]').forEach((svg) => {
    let start = null, key = null;
    const pt = (e) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const m = p.matrixTransform(svg.getScreenCTM().inverse()); return { x: Math.max(0, Math.min(135, m.x)), y: Math.max(0, Math.min(185, m.y)) }; };
    const put = (a, b) => {
      const i = inputs(key), r1 = (n) => Math.round(n * 2) / 2;
      i.x.value = r1(Math.min(a.x, b.x)); i.y.value = r1(Math.min(a.y, b.y)); i.w.value = r1(Math.abs(b.x - a.x)); i.h.value = r1(Math.abs(b.y - a.y));
      show(key);
    };
    svg.addEventListener('pointerdown', (e) => {
      key = svg.dataset.draw === 'photo' ? 'photo' : backKey();
      if (key === 'photo') { const none = form.querySelector('input[value="none"][name="photoMode"]'); if (none?.checked) form.querySelector('input[name="photoMode"][value="oval"]').checked = true; modes(); }
      start = pt(e); svg.setPointerCapture(e.pointerId); e.preventDefault();
    });
    svg.addEventListener('pointermove', (e) => { if (start) put(start, pt(e)); });
    const end = (e) => { if (start) { put(start, pt(e)); start = null; } };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', () => { start = null; });
  });
  modes();
})();
