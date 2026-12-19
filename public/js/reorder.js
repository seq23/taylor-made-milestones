// Drag to reorder the Live designs (/admin/designs). Moves stay inside a group (uploads, pinned, the rest); on drop the page posts the new order.
// Move up / Move down still work without this script or a mouse.
(() => {
  const list = document.querySelector('[data-reorder]'), form = document.getElementById('dz-order');
  if (!list || !form) return;
  let dragged = null;
  const now = () => [...list.querySelectorAll('li[data-id]')].map((li) => li.dataset.id).join(',');
  const start = now();
  list.addEventListener('dragstart', (e) => { dragged = e.target.closest('li[data-id]'); if (dragged) { dragged.classList.add('dz-dragging'); e.dataTransfer.effectAllowed = 'move'; } });
  list.addEventListener('dragover', (e) => {
    const over = e.target.closest('li[data-id]');
    if (!dragged || !over || over === dragged || over.dataset.grp !== dragged.dataset.grp) return;
    e.preventDefault();
    const r = over.getBoundingClientRect();
    over.parentNode.insertBefore(dragged, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
  });
  list.addEventListener('dragend', () => {
    if (!dragged) return;
    dragged.classList.remove('dz-dragging'); dragged = null;
    if (now() === start) return;
    form.elements.ids.value = now();
    form.submit();
  });
})();
