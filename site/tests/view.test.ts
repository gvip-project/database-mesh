import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIELDS } from '../src/lib/effects.ts';
import { buildMesh } from '../src/lib/mesh.ts';
import { fieldIndex } from '../src/lib/view.ts';
import { fixture } from './helpers.ts';

describe('fieldIndex', () => {
  it('splits every flow into documented and not, field by field', async () => {
    const { mesh } = await buildMesh(fixture());
    const index = fieldIndex(mesh);
    expect(index.map((entry) => entry.field.id)).toEqual(FIELDS.map((field) => field.id));
    for (const { field, documented, undocumented } of index) {
      expect(documented.length + undocumented).toBe(mesh.hops.length);
      for (const hop of documented) expect(hop.fields[field.id].primary).not.toBeNull();
    }
    expect(index.find((entry) => entry.field.id === 'review')!.documented.map((hop) => hop.slug).sort()).toEqual([
      'github-advisories--gitlab-advisory-database',
      'github-advisories--osv',
      'mitre-cve--nvd',
      'nvd--github-advisories',
    ]);
  });
});

describe('the site’s own code', () => {
  it('has no source file that names the record', () => {
    const source = path.join(import.meta.dirname, '..', 'src');
    const files = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((name) => statSync(path.join(source, name)).isFile());
    expect(files.length).toBeGreaterThan(20);
    const naming = files.filter((name) => /CVE-2026-50628|cxf|GHSA-/i.test(readFileSync(path.join(source, name), 'utf8')));
    expect(naming).toEqual([]);
  });
});
