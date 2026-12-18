import { afterEach, describe, expect, it, vi } from 'vitest';
import { editUrl, href, sourceUrl } from '../src/lib/urls.ts';

afterEach(() => vi.unstubAllEnvs());

describe('href', () => {
  it.each(['/', '', undefined])('works at the root (BASE_PATH=%s)', (base) => {
    vi.stubEnv('BASE_PATH', base);
    expect(href('/')).toBe('/');
    expect(href('databases/nvd')).toBe('/databases/nvd/');
  });

  it.each(['/mesh', '/mesh/', 'mesh'])('works under a sub-path (BASE_PATH=%s)', (base) => {
    vi.stubEnv('BASE_PATH', base);
    expect(href('')).toBe('/mesh/');
    expect(href('/streams?from=a&to=b')).toBe('/mesh/streams/?from=a&to=b');
    expect(href('databases/nvd#scope')).toBe('/mesh/databases/nvd/#scope');
    expect(href('404.html')).toBe('/mesh/404.html');
  });
});

describe('repository links', () => {
  it('pins source links to the built commit and lines', () => {
    vi.stubEnv('GITHUB_REPOSITORY', 'o/r');
    vi.stubEnv('GITHUB_SHA', 'abc123');
    expect(sourceUrl({ file: 'databases/nvd.md', startLine: 3, endLine: 5 })).toBe(
      'https://github.com/o/r/blob/abc123/databases/nvd.md?plain=1#L3-L5',
    );
  });

  it('edits on main of the default repository', () => {
    vi.stubEnv('GITHUB_REPOSITORY', '');
    expect(editUrl('databases/nvd.md')).toBe('https://github.com/boschglobal/gvip-database-mesh/edit/main/databases/nvd.md');
  });
});
