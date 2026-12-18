/** Validates the built site: internal links, one page per thing, and no build-time code. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { loadCorpus, safeDecode } from '../src/lib/corpus.ts';
import { buildMesh } from '../src/lib/mesh.ts';

/** Text that only Mermaid's parser or ELK would carry. */
const BUILD_ONLY = /getDiagramFromText|mermaidAPI|org\.eclipse\.elk/;

const isFile = (file: string) => existsSync(file) && statSync(file).isFile();

interface Page {
  ids: Set<string>;
  links: string[];
  scripts: string;
}

function read(file: string): Page {
  const { window } = new JSDOM(readFileSync(file, 'utf8'));
  const page: Page = { ids: new Set(), links: [], scripts: '' };
  const visit = (root: Document | DocumentFragment) => {
    for (const element of root.querySelectorAll('*')) {
      if (element.id) page.ids.add(element.id);
      for (const name of ['href', 'src']) {
        const value = element.getAttribute(name);
        if (value !== null) page.links.push(value);
      }
      if (element.localName === 'script') page.scripts += element.textContent;
      if ('content' in element && element.localName === 'template') visit((element as HTMLTemplateElement).content);
    }
  };
  visit(window.document);
  window.close();
  return page;
}

export function checkDist(dist: string, base: string, routes: string[]): string[] {
  const errors: string[] = [];
  const prefix = `/${base.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/');
  const files = readdirSync(dist, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => isFile(path.join(dist, file)))
    .sort();
  const pages = new Map(files.filter((file) => file.endsWith('.html')).map((file) => [file, read(path.join(dist, file))]));

  for (const route of routes) {
    if (!pages.has(`${route}/index.html`)) errors.push(`${route}: there is no page for it`);
  }
  for (const file of files.filter((name) => name.endsWith('.js'))) {
    if (BUILD_ONLY.test(readFileSync(path.join(dist, file), 'utf8'))) errors.push(`${file}: ships Mermaid or ELK code`);
  }
  for (const [file, page] of pages) {
    if (BUILD_ONLY.test(page.scripts)) errors.push(`${file}: ships Mermaid or ELK code`);
    for (const link of page.links) {
      if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(link)) continue;
      const [target = '', fragment = ''] = link.split('#', 2);
      const clean = safeDecode(target.split('?')[0]!);
      let found = file;
      if (clean) {
        const absolute = clean.startsWith('/') ? clean : path.posix.join(prefix, path.posix.dirname(file), clean);
        if (!`${absolute}/`.startsWith(prefix)) {
          errors.push(`${file}: ${link} is outside the base path ${prefix}`);
          continue;
        }
        const inside = absolute.slice(prefix.length).replace(/\/$/, '');
        const candidates = [inside, path.posix.join(inside, 'index.html')];
        const hit = candidates.find((candidate) => files.includes(candidate));
        if (!hit) {
          errors.push(`${file}: ${link} does not resolve`);
          continue;
        }
        found = hit;
      }
      if (fragment && !pages.get(found)?.ids.has(safeDecode(fragment))) {
        errors.push(`${file}: ${link} has no such anchor`);
      }
    }
  }
  return errors;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const site = path.join(import.meta.dirname, '..');
  const root = path.resolve(process.env.MESH_ROOT ?? path.join(site, '..'));
  const { mesh } = await buildMesh(loadCorpus(root));
  const routes = [
    ...mesh.databases.map((page) => `databases/${page.slug}`),
    ...mesh.hops.map((hop) => `hops/${hop.slug}`),
    ...mesh.caseStudies.map((study) => `case-studies/${study.slug}`),
  ];
  const errors = checkDist(path.join(site, 'dist'), process.env.BASE_PATH ?? '/', routes);
  for (const error of errors) console.error(error);
  console.log(`${routes.length} expected pages checked, ${errors.length} problems`);
  process.exitCode = errors.length ? 1 : 0;
}
