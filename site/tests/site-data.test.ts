import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { getSite, getSiteData, resetSite } from '../src/lib/site-data.ts';
import { FIXTURE } from './helpers.ts';

const scratch = mkdtempSync(path.join(tmpdir(), 'site-data-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
afterEach(() => {
  vi.unstubAllEnvs();
  resetSite();
});

describe('getSite', () => {
  it('loads once, and keeps warnings', async () => {
    vi.stubEnv('MESH_ROOT', FIXTURE);
    const mesh = await getSite();
    expect(mesh.hops).toHaveLength(23);
    expect(await getSite()).toBe(mesh);
    expect((await getSiteData()).problems.length).toBeGreaterThan(0);
  });

  it('throws on errors, not on warnings, listing every error', async () => {
    const root = path.join(scratch, 'broken');
    cpSync(FIXTURE, root, { recursive: true });
    const file = path.join(root, 'databases/nvd.md');
    writeFileSync(file, readFileSync(file, 'utf8').replace('## Scope', '## A').replace('## Feeds into', '## B'));
    vi.stubEnv('MESH_ROOT', root);
    await expect(getSite()).rejects.toThrow(/missing-section.*"Scope"[\s\S]*missing-section.*"Feeds into"/);
    await expect(getSite()).rejects.not.toThrow(/flow-drift/);
  });
});
