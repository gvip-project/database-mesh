import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadCorpus, parseDoc } from '../src/lib/corpus.ts';
import { FIXTURE, fixture } from './helpers.ts';

const scratch = mkdtempSync(path.join(tmpdir(), 'corpus-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe('loadCorpus', () => {
  it('finds the data pages and leaves templates and indexes out', () => {
    const corpus = fixture();
    expect(corpus.databases.map((doc) => doc.file)).toEqual([
      'databases/cisa-kev.md',
      'databases/euvd.md',
      'databases/github-advisories.md',
      'databases/gitlab-advisory-database.md',
      'databases/mitre-cve.md',
      'databases/nvd.md',
      'databases/osv.md',
      'databases/vulnerablecode.md',
    ]);
    expect(corpus.caseStudies.map((doc) => doc.file)).toEqual(['case-studies/cve-2026-50628-cxf.md']);
    expect(corpus.databaseIndex.file).toBe('databases/README.md');
    expect(corpus.caseStudyIndex.file).toBe('case-studies/README.md');
  });

  it.each(['README.md', 'CONTRIBUTING.md', 'databases/README.md'])('names the path of a missing %s', (file) => {
    const root = path.join(scratch, file.replaceAll('/', '-'));
    cpSync(FIXTURE, root, { recursive: true });
    rmSync(path.join(root, file));
    expect(() => loadCorpus(root)).toThrow(path.join(root, file));
  });

  it('knows which files exist under the root', () => {
    const corpus = fixture();
    expect(corpus.exists('LICENSE')).toBe(true);
    expect(corpus.exists('databases')).toBe(true);
    expect(corpus.exists('databases/nope.md')).toBe(false);
  });

  it('turns reference-style links into plain links', () => {
    const doc = parseDoc('x.md', 'See [NVD][n].\n\n[n]: databases/nvd.md\n');
    expect(JSON.stringify(doc.tree)).toContain('"type":"link"');
    expect(JSON.stringify(doc.tree)).not.toContain('linkReference');
  });
});
