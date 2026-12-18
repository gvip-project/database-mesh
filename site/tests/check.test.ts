import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { annotation, runCheck } from '../scripts/check.ts';
import { FIXTURE } from './helpers.ts';

const scratch = mkdtempSync(path.join(tmpdir(), 'check-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

async function run(root: string, env: Record<string, string> = {}) {
  const lines: string[] = [];
  const status = await runCheck(root, env, (line) => lines.push(line));
  return { status, output: lines.join('\n') };
}

describe('runCheck', () => {
  it('succeeds on warnings and prints the flow-by-field table', async () => {
    const { status, output } = await run(FIXTURE);
    expect(status).toBe(0);
    expect(output).toMatch(/^warning databases\/cisa-kev\.md:40 flow-drift: CISA KEV → MITRE CVE List/m);
    expect(output).toMatch(/mitre-cve--nvd\s+dropped\s+dropped \+ kept\s+dropped \+ altered, added/);
    expect(output).toContain('0 errors');
    expect(output).not.toContain('::warning');
  });

  it('fails on an error and annotates it on GitHub', async () => {
    const root = path.join(scratch, 'broken');
    cpSync(FIXTURE, root, { recursive: true });
    const file = path.join(root, 'databases/nvd.md');
    writeFileSync(file, readFileSync(file, 'utf8').replace('## Scope', '## Coverage'));
    const { status, output } = await run(root, { GITHUB_ACTIONS: 'true' });
    expect(status).toBe(1);
    expect(output).toMatch(/^error databases\/nvd\.md:1 missing-section: /m);
    expect(output).toMatch(/^::error file=databases\/nvd\.md,line=1,title=missing-section::/m);
  });

  it('fails with the path when a root file is missing', async () => {
    const { status, output } = await run(path.join(scratch, 'nowhere'));
    expect(status).toBe(1);
    expect(output).toContain(path.join(scratch, 'nowhere', 'README.md'));
  });
});

describe('annotation', () => {
  it('escapes percent signs and line breaks', () => {
    const problem = { severity: 'warning' as const, code: 'x', message: '50%\r\nmore', ref: { file: 'a.md', startLine: 2, endLine: 2 } };
    expect(annotation(problem)).toBe('::warning file=a.md,line=2,title=x::50%25%0D%0Amore');
  });
});
