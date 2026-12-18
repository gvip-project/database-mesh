import { describe, expect, it } from 'vitest';
import { parseDoc } from '../src/lib/corpus.ts';
import { parseFlowchart } from '../src/lib/mermaid.ts';
import { createResolver } from '../src/lib/names.ts';
import { fixture } from './helpers.ts';

async function setup(corpus = fixture()) {
  const block = corpus.readme.tree.children.find((node) => node.type === 'code' && node.lang === 'mermaid');
  if (block?.type !== 'code') throw new Error('no master graph');
  const master = await parseFlowchart(block.value, { file: 'README.md', startLine: 1, endLine: 2 });
  return createResolver(corpus, master);
}

describe('createResolver', () => {
  it.each(['GitHub', 'GitHub Advisories', 'GitHub Advisory Database'])('resolves "%s"', async (name) => {
    expect((await setup()).resolve({ lines: [name] })).toBe('github-advisories');
  });

  it('keys a node without a page by its slugified name', async () => {
    const resolver = await setup();
    expect(resolver.resolve({ lines: ['CNAs'] })).toBe('cnas');
    expect(resolver.resolve({ lines: ['CISA ADP', '(Vulnrichment)'] })).toBe('cisa-adp');
    expect(resolver.resolve({ lines: ['Ecosystem databases'] })).toBe('ecosystem-databases');
  });

  it('falls back to the first line, then to the id without trailing digits', async () => {
    const resolver = await setup();
    expect(resolver.resolve({ id: 'X', lines: ['OSV.dev', 'DILUTED: stub'] })).toBe('osv');
    expect(resolver.resolve({ id: 'NVD2', lines: ['the old record'] })).toBe('nvd');
  });

  it('leaves a local-only box unresolved', async () => {
    expect((await setup()).resolve({ id: 'CSAF', lines: ['Vendor CSAF feeds,', 'national CSIRTs'] })).toBeUndefined();
  });

  it('ignores link text that points to two pages and says so', async () => {
    const corpus = fixture();
    corpus.databases.push(parseDoc('databases/extra.md', '# Extra\n\n[Shared](nvd.md) and [Shared](osv.md)\n'));
    const resolver = await setup(corpus);
    expect(resolver.resolve({ lines: ['Shared'] })).toBeUndefined();
    expect(resolver.problems).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'ambiguous-alias' }),
    ]);
  });
});
