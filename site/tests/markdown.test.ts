import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markFragments, parseDoc } from '../src/lib/corpus.ts';
import { renderNodes } from '../src/lib/markdown.ts';

beforeEach(() => {
  vi.stubEnv('BASE_PATH', '/mesh');
  vi.stubEnv('GITHUB_REPOSITORY', 'o/r');
  vi.stubEnv('GITHUB_SHA', 'abc');
});
afterEach(() => vi.unstubAllEnvs());

function render(text: string, file = 'databases/nvd.md') {
  const doc = parseDoc(file, text);
  return renderNodes(doc.tree.children, { file, startLine: 1, endLine: 1 });
}

describe('renderNodes', () => {
  it('drops raw HTML and javascript: links', () => {
    const html = render('<script>alert(1)</script>\n\nHi <img src=x onerror=alert(1)> [go](javascript:alert(1)) ![i](data:text/html,x)');
    expect(html).not.toMatch(/script|onerror|javascript:|data:/i);
    expect(html).toContain('Hi');
    expect(html).toContain('go');
  });

  it('turns links to pages into site routes', () => {
    const html = render('[a](mitre-cve.md) [b](../case-studies/cve-1.md#lessons) [c](README.md) [d](../README.md) [e](../CONTRIBUTING.md)');
    expect(html).toContain('href="/mesh/databases/mitre-cve/"');
    expect(html).toContain('href="/mesh/case-studies/cve-1/#lessons"');
    expect(html).toContain('href="/mesh/databases/"');
    expect(html).toContain('href="/mesh/"');
    expect(html).toContain('href="/mesh/contribute/"');
  });

  it('turns other relative links into GitHub links and leaves the rest', () => {
    const html = render('[t](TEMPLATE.md) [l](../LICENSE) [x](https://example.org/a) <https://example.org/b> [h](#scope)');
    expect(html).toContain('href="https://github.com/o/r/blob/abc/databases/TEMPLATE.md"');
    expect(html).toContain('href="https://github.com/o/r/blob/abc/LICENSE"');
    expect(html).toContain('href="https://example.org/a"');
    expect(html).toContain('href="https://example.org/b"');
    expect(html).toContain('href="#scope"');
  });

  it('gives headings the anchors GitHub gives them, and renders tables', () => {
    const html = render("### The record's journey\n\n| a |\n|---|\n| b |");
    expect(html).toContain('<h3 id="the-records-journey">');
    expect(html).toContain('<table>');
  });

  it('numbers repeated headings as GitHub does', () => {
    const html = render('## Gaps\n\n## Gaps <!-- again -->\n\n## Gaps');
    expect([...html.matchAll(/ id="([^"]*)"/g)].map((match) => match[1])).toEqual(['gaps', 'gaps-1', 'gaps-2']);
  });

  it('links footnotes to ids that exist, also when the note is written elsewhere', () => {
    const doc = parseDoc('databases/nvd.md', 'Text.[^a]\n\n## Sources\n\n[^a]: The note.\n');
    const html = renderNodes(doc.tree.children.slice(0, 1), { file: doc.file, startLine: 1, endLine: 1 });
    const ids = new Set([...html.matchAll(/ id="([^"]*)"/g)].map((match) => match[1]));
    const targets = [...html.matchAll(/ href="#([^"]*)"/g)].map((match) => match[1]);
    expect(targets).toHaveLength(2);
    for (const target of targets) expect(ids).toContain(target);
    expect(html).toContain('The note.');
  });

  it('sends a fragment the site does not show to GitHub', () => {
    const readme = parseDoc('README.md', '# Mesh\n\n## The mesh at a glance\n\n## Why this matters\n');
    const index = parseDoc('case-studies/README.md', '# Case studies\n');
    const study = parseDoc('case-studies/c.md', '# C\n\n## Timeline\n\n### Early\n');
    const page = parseDoc(
      'databases/nvd.md',
      '# NVD\n\n[a](../README.md#the-mesh-at-a-glance) [b](../README.md#why-this-matters) [c](../case-studies/README.md#case-studies) [d](../case-studies/c.md#early) [e](../case-studies/c.md#timeline) [f](#nvd)\n',
    );
    markFragments([readme, index, study, page]);
    const html = renderNodes(page.tree.children, { file: page.file, startLine: 1, endLine: 1 });
    expect([...html.matchAll(/ href="([^"]*)"/g)].map((match) => match[1])).toEqual([
      'https://github.com/o/r/blob/abc/README.md#the-mesh-at-a-glance',
      'https://github.com/o/r/blob/abc/README.md#why-this-matters',
      'https://github.com/o/r/blob/abc/case-studies/README.md#case-studies',
      'https://github.com/o/r/blob/abc/case-studies/c.md#early',
      '/mesh/case-studies/c/#timeline',
      '#nvd',
    ]);
  });

  it('points in-page links at their own page when shown on another one', () => {
    const doc = parseDoc('databases/nvd.md', '[s](#scope)');
    const html = renderNodes(doc.tree.children, { file: doc.file, startLine: 1, endLine: 1 }, { elsewhere: true });
    expect(html).toContain('href="/mesh/databases/nvd/#scope"');
  });

  it('splits long identifiers where they may break, when asked, and keeps their text', () => {
    const doc = parseDoc('databases/nvd.md', 'Use `org.apache.cxf:cxf-rt` or `a/b`, not `plain`.\n\n```\nx:y\n```\n');
    const ref = { file: doc.file, startLine: 1, endLine: 1 };
    const html = renderNodes(doc.tree.children, ref, { identifiers: true });
    expect(html).toContain('<code><span class="piece">org.apache.cxf:</span><span class="piece">cxf-rt</span></code>');
    expect(html).toContain('<code><span class="piece">a/</span><span class="piece">b</span></code>');
    expect(html).toContain('<code>plain</code>');
    expect(html).toContain('<pre><code>x:y');
    expect(renderNodes(doc.tree.children, ref)).not.toContain('class="piece"');
  });

  it('drops a header row that says nothing', () => {
    expect(render('| | |\n|---|---|\n| a | b |')).not.toContain('<thead>');
    expect(render('| h | |\n|---|---|\n| a | b |')).toContain('<thead>');
  });

  it('does not change the document it renders', () => {
    const doc = parseDoc('databases/nvd.md', '[a](mitre-cve.md)');
    renderNodes(doc.tree.children, { file: doc.file, startLine: 1, endLine: 1 });
    expect(JSON.stringify(doc.tree)).toContain('"url":"mitre-cve.md"');
  });
});
