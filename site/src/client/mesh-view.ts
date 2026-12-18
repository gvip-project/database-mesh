/** Selection and the field lens on the mesh map. The server renders everything; this only marks it. */
import { EFFECTS, FIELDS } from '../lib/effects.ts';
import type { Effect } from '../lib/model.ts';
import { SIDE_LABELS, sides, type Side } from '../lib/streams.ts';

export function init(root: HTMLElement, options: { narrow?: MediaQueryList } = {}): void {
  const all = <T extends Element = SVGElement>(selector: string) => [...root.querySelectorAll<T & Element>(selector)];
  const hops = all('[data-hop]').map((element) => ({
    element,
    slug: element.getAttribute('data-hop')!,
    from: element.getAttribute('data-from')!,
    to: element.getAttribute('data-to')!,
  }));
  const nodes = all('[data-node]').map((element) => ({ element, key: element.getAttribute('data-node')! }));
  const panels = new Map(all<HTMLTemplateElement>('template[data-panel]').map((t) => [t.dataset.panel!, t]));
  const region = root.querySelector<HTMLElement>('[data-panel-region]')!;
  const lens = root.querySelector<HTMLSelectElement>('[data-lens-select]')!;
  const count = root.querySelector<HTMLElement>('[data-lens-count]')!;
  const legend = root.querySelector<HTMLElement>('[data-lens-legend]');
  const home = root.querySelector<HTMLElement>('[data-panel-home]');
  const status = root.querySelector<HTMLElement>('[data-mesh-status]');
  const note = root.querySelector<HTMLElement>('[data-sides-note]');
  /** Below this width there is no map, and the panel opens inside the list. */
  const narrow = options.narrow ?? (typeof matchMedia === 'function' ? matchMedia('(max-width: 47.999rem)') : undefined);
  let selected = '';

  // On a phone the list is the way in; its rows become buttons.
  const rows = all<HTMLElement>('[data-row]').map((link) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = link.className;
    button.setAttribute('data-row', link.getAttribute('data-row')!);
    button.setAttribute('aria-expanded', 'false');
    button.append(...link.childNodes);
    link.replaceWith(button);
    return { element: button, key: button.getAttribute('data-row')! };
  });

  const mark = (element: Element, state: string | undefined) => {
    if (state) element.setAttribute('data-state', state);
    else element.removeAttribute('data-state');
  };

  const hopOf = (key: string) => hops.find((candidate) => candidate.slug === key);

  function tag(element: Element, side: Side | undefined) {
    const text = element.querySelector('[data-tag]');
    if (text) text.textContent = side ? `${SIDE_LABELS[side].symbol} ${SIDE_LABELS[side].label}` : '';
  }

  function highlight() {
    const hop = hopOf(selected);
    const related = selected && !hop ? sides(hops, selected) : undefined;
    hops.forEach((other, index) => {
      const way = related ? (related.edges[index] ?? 'dim') : hop ? (other === hop ? 'selected' : 'dim') : undefined;
      mark(other.element, way);
    });
    for (const { element, key } of [...nodes, ...rows]) {
      const side = related?.nodes.get(key);
      let state: string | undefined;
      if (hop) state = key === hop.from || key === hop.to ? 'selected' : 'dim';
      else if (related) state = key === selected ? 'selected' : (side ?? 'dim');
      mark(element, state);
      tag(element, side);
    }
    if (note) note.hidden = !related;
  }

  /** The panel stands below the map, or on a phone under the row it is about. */
  function place() {
    const key = hopOf(selected)?.from ?? selected;
    const row = narrow?.matches && key ? rows.find((candidate) => candidate.key === key) : undefined;
    for (const other of rows) other.element.setAttribute('aria-expanded', String(other === row));
    const target = row ? row.element.closest('li') : home;
    if (target && region.parentElement !== target) target.append(region);
  }

  function remember() {
    const url = new URL(location.href);
    for (const [name, value] of [['select', selected], ['field', lens.value]] as const) {
      if (value) url.searchParams.set(name, value);
      else url.searchParams.delete(name);
    }
    // A shared link opens where the reader last did something: here, or else at their step.
    if (selected || lens.value) url.hash = 'mesh';
    else if (url.hash === '#mesh') url.hash = '';
    history.replaceState(history.state, '', url);
  }

  function announce() {
    if (!status) return;
    const hop = hopOf(selected);
    const name = (key: string) => nodes.find((node) => node.key === key)?.element.getAttribute('aria-label') || key;
    if (hop) status.textContent = `Flow ${name(hop.from)} → ${name(hop.to)} selected`;
    else if (selected) {
      const into = hops.filter((other) => other.to === selected).length;
      const out = hops.filter((other) => other.from === selected).length;
      status.textContent = `${name(selected)} selected: ${into} direct ${into === 1 ? 'flow' : 'flows'} in, ${out} out`;
    } else status.textContent = 'Selection cleared';
  }

  /** A panel that leaves from above the tapped row, or changes there, must not move the row under the finger. */
  function holding(element: Element, change: () => void) {
    const top = element.getBoundingClientRect().top;
    change();
    const moved = element.getBoundingClientRect().top - top;
    if (moved) window.scrollBy({ top: moved, behavior: 'instant' });
  }

  /** Shows the selection, without touching the address. */
  function show(key: string) {
    selected = key;
    highlight();
    const template = panels.get(key);
    if (template) region.replaceChildren(template.content.cloneNode(true));
    place();
  }

  function select(key: string) {
    const before = selected;
    const inside = region.contains(document.activeElement);
    show(key);
    remember();
    announce();
    // What had focus in the panel is gone with it.
    if (!key && before && inside) {
      const item = narrow?.matches
        ? rows.find((row) => row.key === (hopOf(before)?.from ?? before))?.element
        : [...hops.map((hop) => ({ element: hop.element, key: hop.slug })), ...nodes].find((entry) => entry.key === before)?.element;
      (item as HTMLElement | undefined)?.focus();
    }
  }

  function applyLens() {
    const field = FIELDS.find((candidate) => candidate.id === lens.value);
    let documented = 0;
    let starred = 0;
    for (const { element } of hops) {
      const symbol = element.querySelector('.mark text');
      if (!field) {
        element.removeAttribute('data-effect');
        if (symbol) symbol.textContent = '';
        continue;
      }
      const effect = (element.getAttribute(`data-${field.id}`) ?? 'none') as Effect | 'none';
      if (effect !== 'none') documented++;
      element.setAttribute('data-effect', effect);
      const more = element.hasAttribute(`data-${field.id}-also`);
      if (more) starred++;
      if (symbol) symbol.textContent = `${EFFECTS[effect].symbol}${more ? '*' : ''}`;
    }
    if (field) root.setAttribute('data-lens', field.id);
    else root.removeAttribute('data-lens');
    if (legend) legend.hidden = !field;
    count.textContent = field ? `${field.label}: documented on ${documented} of ${hops.length} flows` : '';
    if (starred) {
      // The star is drawn on the map, so its meaning goes where the map goes.
      const hint = document.createElement('span');
      hint.className = 'map-note';
      hint.textContent = '. * marks a flow with other effects too; select it to see them.';
      count.append(hint);
    }
    // Where there is no map, the flows that document the field are listed instead.
    for (const list of all<HTMLElement>('[data-lens-flows]')) list.hidden = list.dataset.lensFlows !== field?.id;
  }

  const keyOf = (target: EventTarget | null) => {
    const item = (target as Element | null)?.closest?.('[data-hop], [data-hit], [data-node]');
    if (!item || !root.querySelector('[data-map]')?.contains(item)) return undefined;
    return item.getAttribute('data-hop') ?? item.getAttribute('data-hit') ?? item.getAttribute('data-node') ?? undefined;
  };

  // The wide area beside a line is not inside its flow, so the flow is marked from here.
  for (const type of ['pointerover', 'pointerout']) {
    root.addEventListener(type, (event) => {
      const slug = (event.target as Element).closest('[data-hit]')?.getAttribute('data-hit');
      const hop = hops.find((candidate) => candidate.slug === slug);
      hop?.element.toggleAttribute('data-hover', type === 'pointerover');
    });
  }

  const modified = (event: MouseEvent) =>
    event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;

  root.addEventListener('click', (event) => {
    if (modified(event)) return;
    if ((event.target as Element).closest('[data-clear]')) return select('');
    const button = (event.target as Element).closest('button[data-row]');
    if (button) {
      const row = button.getAttribute('data-row')!;
      return holding(button, () => select(row === selected ? '' : row));
    }
    const key = keyOf(event.target);
    if (key === undefined) return;
    event.preventDefault();
    select(key);
  });

  // Links already turn Enter into a click; the boxes without a page are not links.
  for (const { element, key } of nodes) {
    if (element.tagName.toLowerCase() === 'a') continue;
    element.setAttribute('tabindex', '0');
    element.setAttribute('role', 'button');
    element.addEventListener('keydown', (event) => {
      const pressed = (event as KeyboardEvent).key;
      if (pressed !== 'Enter' && pressed !== ' ') return;
      event.preventDefault();
      select(key);
    });
  }

  // Anywhere on the page may offer a flow to look at, such as the entries by field.
  document.addEventListener('click', (event) => {
    const link = (event.target as Element).closest?.('[data-select]');
    const slug = link?.getAttribute('data-select') ?? '';
    if (!root.isConnected || modified(event) || !hopOf(slug)) return;
    event.preventDefault();
    select(slug);
    (narrow?.matches ? region : root).scrollIntoView?.({ block: 'start' });
    const title = region.querySelector<HTMLElement>('[data-panel-title]');
    title?.focus({ preventScroll: true });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && selected && root.isConnected) select('');
  });

  lens.addEventListener('change', () => {
    applyLens();
    remember();
  });

  narrow?.addEventListener('change', place);
  root.querySelector<HTMLElement>('[data-controls]')!.hidden = false;

  const { searchParams: query, hash } = new URL(location.href);
  const field = query.get('field') ?? '';
  lens.value = FIELDS.some((candidate) => candidate.id === field) ? field : '';
  applyLens();
  const wanted = query.get('select') ?? '';
  const known = Boolean(hopOf(wanted)) || nodes.some((node) => node.key === wanted);
  if (known) show(wanted);
  // The map is far down the page: a shared selection would otherwise open out of sight.
  if ((known || lens.value) && !hash) {
    const reveal = () => root.scrollIntoView?.({ block: 'start' });
    reveal();
    if (document.readyState !== 'complete') window.addEventListener('load', reveal, { once: true });
  }
}
