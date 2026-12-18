/** Path finding over the mesh. Runs both at build time and in the browser. */
export interface Edge {
  from: string;
  to: string;
}

function neighbours(edges: readonly Edge[], from: 'from' | 'to'): Map<string, string[]> {
  const to = from === 'from' ? 'to' : 'from';
  const map = new Map<string, string[]>();
  for (const edge of edges) map.set(edge[from], [...(map.get(edge[from]) ?? []), edge[to]]);
  return map;
}

function visit(map: Map<string, string[]>, start: string): Set<string> {
  const seen = new Set<string>();
  const queue = [start];
  for (let at = 0; at < queue.length; at++) {
    for (const next of map.get(queue[at]!) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  seen.delete(start);
  return seen;
}

/** Everything that flows into `key`, and everything it flows into. */
export function reach(edges: readonly Edge[], key: string): { upstream: Set<string>; downstream: Set<string> } {
  return {
    upstream: visit(neighbours(edges, 'to'), key),
    downstream: visit(neighbours(edges, 'from'), key),
  };
}

export type Side = 'upstream' | 'downstream' | 'both';
export type Way = 'in' | 'out' | 'both';

/** How a related database is tagged: always a symbol with a word. */
export const SIDE_LABELS: Record<Side, { label: string; symbol: string }> = {
  upstream: { label: 'Upstream', symbol: '↑' },
  downstream: { label: 'Downstream', symbol: '↓' },
  both: { label: 'Both', symbol: '↕' },
};

/**
 * Where everything stands seen from `key`: each related database, and for each edge
 * whether data on it comes in towards `key`, goes out from it, or both.
 */
export function sides(edges: readonly Edge[], key: string): { nodes: Map<string, Side>; edges: (Way | undefined)[] } {
  const { upstream, downstream } = reach(edges, key);
  const nodes = new Map<string, Side>();
  for (const node of upstream) nodes.set(node, downstream.has(node) ? 'both' : 'upstream');
  for (const node of downstream) if (!nodes.has(node)) nodes.set(node, 'downstream');
  upstream.add(key);
  downstream.add(key);
  return {
    nodes,
    edges: edges.map(({ from, to }) => {
      // A direct flow goes the way it points, even inside a cycle.
      if (from === key) return 'out';
      if (to === key) return 'in';
      const above = upstream.has(from) && upstream.has(to);
      const below = downstream.has(from) && downstream.has(to);
      return above && below ? 'both' : above ? 'in' : below ? 'out' : undefined;
    }),
  };
}

/** Paths without repeated nodes, shortest first, then in the order of the edges. */
export function findStreams(
  edges: readonly Edge[],
  from: string,
  to: string,
  limit = 50,
): { paths: string[][]; truncated: boolean } {
  const paths: string[][] = [];
  if (from === to) return { paths, truncated: false };
  const downstream = neighbours(edges, 'from');
  // Only nodes that lead to the destination are worth following.
  const useful = reach(edges, to).upstream.add(to);
  const queue: string[][] = useful.has(from) ? [[from]] : [];
  for (let at = 0; at < queue.length && paths.length <= limit; at++) {
    const path = queue[at]!;
    for (const next of downstream.get(path.at(-1)!) ?? []) {
      if (!useful.has(next) || path.includes(next)) continue;
      if (next === to) paths.push([...path, next]);
      else queue.push([...path, next]);
    }
  }
  return { paths: paths.slice(0, limit), truncated: paths.length > limit };
}
