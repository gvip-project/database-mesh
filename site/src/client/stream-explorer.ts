/** Lists every path between the two chosen ends, from server-rendered templates. */
import { findStreams } from '../lib/streams.ts';

interface Graph {
  edges: { from: string; to: string; slug: string }[];
  names: Record<string, string>;
}

export function init(root: HTMLElement): void {
  const graph = JSON.parse(root.querySelector('[data-graph]')!.textContent!) as Graph;
  const form = root.querySelector('form')!;
  const from = form.querySelector<HTMLSelectElement>('select[name="from"]')!;
  const to = form.querySelector<HTMLSelectElement>('select[name="to"]')!;
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const results = root.querySelector<HTMLElement>('[data-results]')!;
  const skeleton = root.querySelector<HTMLTemplateElement>('template[data-skeleton]')!;
  const cells = new Map(
    [...root.querySelectorAll<HTMLTemplateElement>('template[data-hop]')].map((t) => [t.dataset.hop!, t]),
  );
  const known = (key: string | null): key is string => key !== null && Object.hasOwn(graph.names, key);

  function strip(path: string[]): DocumentFragment {
    const fragment = skeleton.content.cloneNode(true) as DocumentFragment;
    fragment.querySelector('h3')!.textContent = path.map((key) => graph.names[key]).join(' → ');
    const rows = [fragment.querySelector('thead tr')!, ...fragment.querySelectorAll('tbody tr')];
    for (let index = 1; index < path.length; index++) {
      const edge = graph.edges.find((candidate) => candidate.from === path[index - 1] && candidate.to === path[index])!;
      const template = cells.get(edge.slug)!.content.cloneNode(true) as DocumentFragment;
      [...template.querySelector('tr')!.children].forEach((cell, row) => rows[row]?.append(cell));
    }
    return fragment;
  }

  function show() {
    const { paths, truncated } = findStreams(graph.edges, from.value, to.value);
    results.replaceChildren(...paths.map(strip));
    if (from.value === to.value) status.textContent = 'Pick two different ends.';
    else if (!paths.length) status.textContent = `No path leads from ${graph.names[from.value]} to ${graph.names[to.value]}.`;
    else if (truncated) status.textContent = `The ${paths.length} shortest paths`;
    else status.textContent = `${paths.length} ${paths.length === 1 ? 'path' : 'paths'}`;
  }

  form.addEventListener('submit', (event) => event.preventDefault());
  form.addEventListener('change', () => {
    show();
    const url = new URL(location.href);
    url.searchParams.set('from', from.value);
    url.searchParams.set('to', to.value);
    history.replaceState(history.state, '', url);
  });
  form.hidden = false;

  const query = new URL(location.href).searchParams;
  const [wantedFrom, wantedTo] = [query.get('from'), query.get('to')];
  if (known(wantedFrom)) from.value = wantedFrom;
  if (known(wantedTo)) to.value = wantedTo;
  if (known(wantedFrom) || known(wantedTo)) show();
}
