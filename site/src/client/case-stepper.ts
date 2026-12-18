/** Walks a case study's timeline, highlighting the database of each event in the journey diagram. */
export function init(root: HTMLElement): void {
  const items = [...root.querySelectorAll<HTMLElement>('.timeline li')];
  const boxes = [...root.querySelectorAll('svg [data-node], svg .node')];
  const controls = root.querySelector<HTMLElement>('[data-controls]');
  if (!controls || !items.length) return;
  const status = controls.querySelector<HTMLElement>('[data-step-status]')!;
  let step = -1;

  /** Scrolls the diagram sideways to a box that is outside its view; the page stays where it is. */
  function reveal(box: Element) {
    const scroller = box.closest<HTMLElement>('.scroll');
    if (!scroller) return;
    const view = scroller.getBoundingClientRect();
    const { left, width } = box.getBoundingClientRect();
    if (left >= view.left && left + width <= view.left + scroller.clientWidth) return;
    scroller.scrollLeft += left + width / 2 - (view.left + scroller.clientWidth / 2);
  }

  function show(next: number) {
    step = next;
    items.forEach((item, index) => {
      if (index === step) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
    const node = items[step]?.dataset.node;
    // An event at a database the diagram does not draw leaves it as it is.
    const drawn = node !== undefined && boxes.some((box) => box.getAttribute('data-node') === node);
    for (const box of boxes) {
      if (drawn) box.setAttribute('data-state', box.getAttribute('data-node') === node ? 'current' : 'dim');
      else box.removeAttribute('data-state');
    }
    if (drawn) reveal(boxes.find((box) => box.getAttribute('data-node') === node)!);
    status.textContent = step < 0 ? '' : `Event ${step + 1} of ${items.length}`;
  }

  controls.querySelector('[data-next]')!.addEventListener('click', () => show(Math.min(step + 1, items.length - 1)));
  controls.querySelector('[data-previous]')!.addEventListener('click', () => show(Math.max(step - 1, 0)));
  items.forEach((item, index) =>
    item.addEventListener('click', (event) => {
      if (!(event.target as Element).closest('a')) show(index);
    }),
  );
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && root.isConnected) show(-1);
  });
  controls.hidden = false;
}
