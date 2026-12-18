import type { Link, Root, RootContent, TableRow } from 'mdast';
import { resolveLink, textOf, type Corpus, type Doc } from './corpus.ts';
import type { Diagram, MeshNode, Problem, SourceRef } from './model.ts';

export interface Resolver {
  /** The mesh node a diagram box or a name stands for, if any. */
  resolve(box: { id?: string; lines: string[] }): string | undefined;
  /** The master graph's nodes, in its order. */
  nodes: MeshNode[];
  problems: Problem[];
}

/** Letters and digits only, after removing everything from the first " (". */
export function normalizeName(name: string): string {
  return name
    .replace(/\s*\n\s*/g, ' ')
    .replace(/ \(.*$/s, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function slugify(name: string): string {
  return name
    .replace(/ \(.*$/s, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
}

export function pageSlug(file: string): string {
  return file.slice(file.lastIndexOf('/') + 1, -'.md'.length);
}

export function refOf(doc: Doc, node: { position?: RootContent['position'] } | undefined): SourceRef {
  return {
    file: doc.file,
    startLine: node?.position?.start.line ?? 1,
    endLine: node?.position?.end.line ?? node?.position?.start.line ?? 1,
  };
}

export function links(node: Root | RootContent): Link[] {
  if (node.type === 'link') return [node];
  return 'children' in node ? node.children.flatMap((child) => links(child)) : [];
}

export function tableRows(node: Root | RootContent): TableRow[] {
  if (node.type === 'table') return node.children.slice(1);
  return 'children' in node ? node.children.flatMap((child) => tableRows(child)) : [];
}

/**
 * Whether a box's id may name its database: a numbered second box, a box without a label,
 * or a label whose first word starts with the id ("ECO[Ecosystem DBs]") or that gives the id
 * in parentheses. A box labelled otherwise ("VC[VulnCheck KEV]") only happens to share the id.
 */
function standsFor(id: string, stem: string, label: string): boolean {
  const word = stem.toLowerCase();
  const text = label.toLowerCase();
  return id !== stem || label === id || text.split(/[^\p{L}\p{N}]+/u)[0]!.startsWith(word) || text.includes(`(${word})`);
}

export function createResolver(corpus: Corpus, master: Diagram): Resolver {
  const problems: Problem[] = [];
  const pages = new Map(corpus.databases.map((doc) => [doc.file, pageSlug(doc.file)]));
  const slugs = new Set(pages.values());
  const pageOf = (doc: Doc, link: Link) => {
    const target = resolveLink(doc.file, link.url);
    return target ? pages.get(target.path) : undefined;
  };

  // Names from the two database tables are authoritative.
  const tableNames = new Map<string, string>();
  for (const doc of [corpus.databaseIndex, corpus.readme]) {
    for (const row of tableRows(doc.tree)) {
      const slug = links(row).map((link) => pageOf(doc, link)).find(Boolean);
      const name = textOf(row.children[0]);
      const alias = normalizeName(name);
      if (!slug || !alias) continue;
      const other = tableNames.get(alias);
      if (other && other !== slug) {
        problems.push({
          severity: 'error',
          code: 'duplicate-name',
          message: `The table name "${name}" is claimed by both ${other} and ${slug}.`,
          ref: refOf(doc, row),
        });
      } else {
        tableNames.set(alias, slug);
      }
    }
  }

  const linkNames = new Map<string, { slugs: Set<string>; text: string; ref: SourceRef }>();
  const docs = [
    corpus.readme,
    corpus.contributing,
    corpus.databaseIndex,
    corpus.caseStudyIndex,
    ...corpus.databases,
    ...corpus.caseStudies,
  ];
  for (const doc of docs) {
    for (const link of links(doc.tree)) {
      const slug = pageOf(doc, link);
      const text = textOf(link);
      const alias = normalizeName(text);
      if (!slug || !alias) continue;
      const entry = linkNames.get(alias) ?? { slugs: new Set<string>(), text, ref: refOf(doc, link) };
      if (!entry.slugs.has(slug) && entry.slugs.size === 1) entry.ref = refOf(doc, link);
      entry.slugs.add(slug);
      linkNames.set(alias, entry);
    }
  }

  const aliases = new Map<string, string>();
  for (const [alias, entry] of linkNames) {
    if (entry.slugs.size === 1) aliases.set(alias, [...entry.slugs][0] as string);
    else if (!tableNames.has(alias)) {
      problems.push({
        severity: 'warning',
        code: 'ambiguous-alias',
        message: `The link text "${entry.text}" points to ${[...entry.slugs].sort().join(' and ')}; it is not used as a name.`,
        ref: entry.ref,
      });
    }
  }
  for (const [alias, slug] of tableNames) aliases.set(alias, slug);

  const nodes: MeshNode[] = [];
  const ids = new Map<string, string>();
  const labels = new Set<string>();
  const problem = (code: string, message: string) =>
    problems.push({ severity: 'error', code, message, ref: master.ref });
  for (const box of master.nodes) {
    const flat = box.lines.join(' ');
    const label = normalizeName(flat);
    const first = normalizeName(box.lines[0] ?? '');
    const page = aliases.get(label) ?? aliases.get(first);
    const paren = flat.indexOf(' (');
    const name = paren < 0 ? flat : flat.slice(0, paren);
    const key = page ?? slugify(flat);
    if (labels.has(label)) {
      problem('duplicate-name', `Two boxes of the master graph are labelled "${name}".`);
    } else if (page && nodes.some((node) => node.key === page)) {
      problem('duplicate-name', `Two boxes of the master graph stand for ${page}.`);
    } else if (!page && slugs.has(key)) {
      problem('duplicate-key', `The master graph box "${name}" has no page but its key "${key}" is a page's name.`);
    } else if (nodes.some((node) => node.key === key)) {
      problem('duplicate-key', `Two boxes of the master graph have the key "${key}".`);
    } else {
      const detail = paren < 0 ? undefined : flat.slice(paren + 2).replace(/\)$/, '');
      nodes.push({ key, name, group: box.group ?? '', ...(detail && { detail }), ...(page && { page }) });
      if (!page) aliases.set(label, key);
    }
    labels.add(label);
    ids.set(box.id, key);
    if (nodes.some((node) => node.key === key)) aliases.set(label, key);
  }

  return {
    nodes,
    problems,
    resolve({ id, lines }) {
      const first = lines[0] ?? '';
      const named =
        aliases.get(normalizeName(lines.join(' '))) ??
        aliases.get(normalizeName(first)) ??
        // "<database>: <state>", the form of the case study template.
        aliases.get(normalizeName(first.split(': ')[0]!));
      if (named !== undefined || id === undefined) return named;
      const stem = id.replace(/\d+$/, '');
      return standsFor(id, stem, lines.join(' ')) ? ids.get(stem) : undefined;
    },
  };
}
