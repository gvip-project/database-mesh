import { beforeAll, describe, expect, it } from 'vitest';
import { buildMesh } from '../src/lib/mesh.ts';
import { findStreams, reach, type Edge, sides } from '../src/lib/streams.ts';
import { fixture } from './helpers.ts';

const edges = (text: string): Edge[] => text.split(' ').map((pair) => ({ from: pair[0]!, to: pair[1]! }));

describe('findStreams', () => {
  let hops: Edge[];
  beforeAll(async () => {
    hops = (await buildMesh(fixture())).mesh.hops;
  });

  it('finds all 9 CNA to VulnerableCode paths', () => {
    const { paths, truncated } = findStreams(hops, 'cnas', 'vulnerablecode');
    expect(paths).toHaveLength(9);
    expect(truncated).toBe(false);
    expect(paths[0]).toEqual(['cnas', 'mitre-cve', 'vulnerablecode']);
    expect(new Set(paths.map((path) => path.join('>'))).size).toBe(9);
    for (const path of paths) expect(new Set(path).size).toBe(path.length);
  });

  it('orders by length, then by the order of the edges, and stops at the limit', () => {
    const graph = edges('ab bd ac cd ad');
    expect(findStreams(graph, 'a', 'd').paths).toEqual([
      ['a', 'd'],
      ['a', 'b', 'd'],
      ['a', 'c', 'd'],
    ]);
    expect(findStreams(graph, 'a', 'd', 2)).toEqual({ paths: [['a', 'd'], ['a', 'b', 'd']], truncated: true });
    expect(findStreams(graph, 'a', 'd', 3).truncated).toBe(false);
  });

  it('terminates on cycles', () => {
    expect(findStreams(edges('ab ba bc ca'), 'a', 'c').paths).toEqual([['a', 'b', 'c']]);
  });

  it('returns nothing for the same or an unknown endpoint', () => {
    for (const [from, to] of [['cnas', 'cnas'], ['cnas', 'nope'], ['nope', 'nvd'], ['vulnerablecode', 'cnas']]) {
      expect(findStreams(hops, from!, to!)).toEqual({ paths: [], truncated: false });
    }
  });
});

describe('reach', () => {
  it('follows both directions through cycles without returning the start', () => {
    const { upstream, downstream } = reach(edges('xa ab ba bc'), 'a');
    expect([...upstream].sort()).toEqual(['b', 'x']);
    expect([...downstream].sort()).toEqual(['b', 'c']);
  });
});

describe('sides', () => {
  const edges = (list: string) => list.split(' ').map((pair) => ({ from: pair[0]!, to: pair[1]! }));
  const of = (list: string, key: string) => {
    const result = sides(edges(list), key);
    return { nodes: Object.fromEntries(result.nodes), edges: result.edges };
  };

  it('tells upstream from downstream along a chain', () => {
    expect(of('ab bc cd', 'b')).toEqual({ nodes: { a: 'upstream', c: 'downstream', d: 'downstream' }, edges: ['in', 'out', 'out'] });
  });

  it('calls a database on a cycle both, and keeps the direction of the direct flows', () => {
    expect(of('ab ba', 'a')).toEqual({ nodes: { b: 'both' }, edges: ['out', 'in'] });
    expect(of('ab bc ca', 'a')).toEqual({ nodes: { b: 'both', c: 'both' }, edges: ['out', 'both', 'in'] });
  });

  it('leaves out what is unrelated, and a flow that goes around the selection', () => {
    expect(of('us sd ud xy', 's')).toEqual({ nodes: { u: 'upstream', d: 'downstream' }, edges: ['in', 'out', undefined, undefined] });
  });
});
