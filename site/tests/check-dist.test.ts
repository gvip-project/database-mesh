import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkDist } from '../scripts/check-dist.ts';

const scratch = mkdtempSync(path.join(tmpdir(), 'dist-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

let count = 0;
function dist(files: Record<string, string>): string {
  const root = path.join(scratch, String(count++));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

describe('checkDist', () => {
  it('accepts links and fragments that resolve under the base path', () => {
    const root = dist({
      'index.html': '<h1 id="top">x</h1><a href="/m/a/?q=1#part">a</a> <a href="#top">t</a> <a href="https://x.test/">e</a><script src="/m/_astro/a.js"></script>',
      'a/index.html': '<h2 id="part">p</h2><a href="/m/">home</a>',
      '_astro/a.js': 'console.log(1)',
    });
    expect(checkDist(root, '/m', ['a'])).toEqual([]);
  });

  it('reports dead links, dead fragments and links outside the base, also inside templates', () => {
    const root = dist({
      'index.html': '<a href="/m/nope/">1</a><a href="/a/">2</a><a href="#gone">3</a><template><a href="/m/a/#no">4</a></template>',
      'a/index.html': '',
    });
    const errors = checkDist(root, '/m/', []);
    expect(errors).toHaveLength(4);
    expect(errors.join('\n')).toMatch(/\/m\/nope\/[\s\S]*\/a\/[\s\S]*#gone[\s\S]*#no/);
  });

  it('reports a missing page and shipped build-time code', () => {
    const root = dist({ 'index.html': '', '_astro/big.js': 'x.getDiagramFromText(y)', 'c/index.html': '<script>"org.eclipse.elk"</script>' });
    const errors = checkDist(root, '/', ['hops/a--b']);
    expect(errors).toEqual([
      expect.stringContaining('hops/a--b'),
      expect.stringContaining('_astro/big.js'),
      expect.stringContaining('c/index.html'),
    ]);
  });

  it('reports a link that cannot be decoded instead of failing on it', () => {
    const root = dist({ 'index.html': '<a href="/%zz">1</a><a href="#%zz">2</a>' });
    expect(checkDist(root, '/', [])).toHaveLength(2);
  });
});
