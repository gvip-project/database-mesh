import { describe, expect, it } from 'vitest';
import { parseFlowchart } from '../src/lib/mermaid.ts';
import { fixture } from './helpers.ts';

const ref = { file: 'x.md', startLine: 10, endLine: 30 };

function masterSource() {
  const block = fixture().readme.tree.children.find((node) => node.type === 'code' && node.lang === 'mermaid');
  if (block?.type !== 'code') throw new Error('no master graph');
  return block.value;
}

describe('parseFlowchart', () => {
  it('reads the master graph', async () => {
    const diagram = await parseFlowchart(masterSource(), ref);
    expect(diagram.nodes).toHaveLength(11);
    expect(diagram.edges).toHaveLength(19);
    expect(diagram.groups.map((group) => group.title)).toEqual([
      'Origin',
      'Canonical record',
      'Enrichment',
      'Curated subsets',
      'Aggregators',
    ]);
    expect(diagram.edges.filter((edge) => edge.dashed).map((edge) => `${edge.from}>${edge.to}`)).toEqual(['MITRE>OSV']);
    const cna = diagram.nodes.find((node) => node.id === 'CNA');
    expect(cna).toMatchObject({ group: 'origin', lines: ['CNAs', '(vendors, projects,', 'GitHub, Apache, Red Hat, ...)'] });
    expect(diagram.edges[1]?.label).toBe('lossy conversion: title and package coordinates dropped');
    expect(diagram.ref).toEqual(ref);
  });

  it('accepts the -->|label| form and decodes characters', async () => {
    const diagram = await parseFlowchart('flowchart LR\n  A -->|CPEs & <br/>scores| B', ref);
    expect(diagram.edges[0]?.label).toBe('CPEs & scores');
  });

  it('reads a written-out \\n as a line break, and an arrow-less link as going nowhere', async () => {
    const diagram = await parseFlowchart('flowchart LR\n  A -- "title\\ndropped" --> B\n  B --- C\n  C ~~~ D', ref);
    expect(diagram.edges.map((edge) => [edge.label, edge.headless ?? false])).toEqual([
      ['title dropped', false],
      ['', true],
    ]);
  });

  it('reads a leading all-caps word before a colon as the status', async () => {
    const diagram = await parseFlowchart('flowchart LR\n  A["NVD<br/>DEGRADED: broad CPE"] --> B["MITRE record"]', ref);
    expect(diagram.nodes[0]?.status).toBe('DEGRADED');
    expect(diagram.nodes[1]?.status).toBeUndefined();
  });

  it('reports a syntax error at its Markdown line', async () => {
    const source = '%% a comment\nflowchart LR\n  A --> B\n  B -- "x --> C\n  C --> D';
    await expect(parseFlowchart(source, ref)).rejects.toMatchObject({
      line: 14,
      message: expect.stringMatching(/on line 14\b/),
    });
  });

  it('does not leave a browser window behind', async () => {
    await parseFlowchart('flowchart LR\n  A["x"] --> B', ref);
    expect('window' in globalThis).toBe(false);
    expect('document' in globalThis).toBe(false);
  });
});
