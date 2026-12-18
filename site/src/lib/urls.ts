/** Every link the site writes goes through here. Build time only. */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { SourceRef } from './model.ts';

export function meshRoot(): string {
  return path.resolve(process.env.MESH_ROOT ?? path.join(process.cwd(), '..'));
}

/** A link to a page or asset of this site. Pages end in "/". */
export function href(to: string): string {
  const base = (process.env.BASE_PATH ?? '').replace(/^\/+|\/+$/g, '');
  const [, route = '', suffix = ''] = /^([^?#]*)(.*)$/.exec(to) ?? [];
  const clean = route.replace(/^\/+|\/+$/g, '');
  const slash = clean && !/\.[a-z0-9]+$/i.test(clean) ? '/' : '';
  return `${base ? `/${base}` : ''}/${clean}${slash}${suffix}`;
}

const repository = () => `https://github.com/${process.env.GITHUB_REPOSITORY || 'boschglobal/gvip-database-mesh'}`;

let head: string | undefined;
export function commit(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  if (head === undefined) {
    try {
      head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: meshRoot(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      head = 'main';
    }
  }
  return head;
}

export function blobUrl(file: string, fragment = ''): string {
  return `${repository()}/blob/${commit()}/${encodeURI(file)}${fragment && `#${fragment}`}`;
}

export function sourceUrl({ file, startLine, endLine }: SourceRef): string {
  return `${blobUrl(file)}?plain=1#L${startLine}-L${endLine}`;
}

export function editUrl(file: string): string {
  return `${repository()}/edit/main/${encodeURI(file)}`;
}

/** The site route that shows a Markdown file, if one does. */
export function pageRoute(file: string): string | undefined {
  if (file === 'README.md') return '';
  if (file === 'CONTRIBUTING.md') return 'contribute';
  const match = /^(databases|case-studies)\/([^/]+)\.md$/.exec(file);
  if (!match || match[2] === 'TEMPLATE') return undefined;
  return match[2] === 'README' ? match[1] : `${match[1]}/${match[2]}`;
}
