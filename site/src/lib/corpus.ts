import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Definition, FootnoteDefinition, Link, Nodes, Root, RootContent } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

export interface Doc {
  /** Repository-relative path, with forward slashes. */
  file: string;
  text: string;
  tree: Root;
}

export interface Corpus {
  root: string;
  readme: Doc;
  contributing: Doc;
  databaseIndex: Doc;
  caseStudyIndex: Doc;
  databases: Doc[];
  caseStudies: Doc[];
  /** Whether a repository-relative path exists. */
  exists(file: string): boolean;
}

declare module 'mdast' {
  interface HeadingData {
    /** The fragment GitHub gives this heading. */
    anchor?: string;
  }
  interface LinkData {
    /** The link's fragment is not on the page the site makes of its target. */
    offSite?: boolean;
  }
  interface FootnoteReferenceData {
    definition?: FootnoteDefinition;
  }
}

const parser = unified().use(remarkParse).use(remarkGfm);

/** Node types whose children are blocks, which have to stay apart when read as text. */
const BLOCK_PARENTS = new Set(['root', 'list', 'listItem', 'blockquote', 'table', 'tableRow', 'footnoteDefinition']);

function rawText(node: Nodes): string {
  // Comments and tags say nothing; a line break separates words.
  if (node.type === 'html') return /^<br\b/i.test(node.value) ? ' ' : '';
  if (node.type === 'break') return ' ';
  if (node.type === 'code') return '';
  if (node.type === 'image') return node.alt ?? '';
  if ('value' in node) return node.value;
  if (!('children' in node)) return '';
  if (!BLOCK_PARENTS.has(node.type)) return node.children.map(rawText).join('');
  return node.children
    .map((child) => rawText(child).trim())
    .filter(Boolean)
    .reduce((text, next) => (text ? `${text}${/[.;:!?]$/.test(text) ? ' ' : '; '}${next}` : next), '');
}

/**
 * What a reader sees of a node, on one line. Blocks and list items are separated as clauses,
 * so that neighbouring items never read as one sentence.
 */
export function textOf(node: Nodes | undefined): string {
  return node ? rawText(node).replace(/\s+/g, ' ').trim() : '';
}

/** The anchor GitHub gives a heading. */
export function anchor(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

function walk(node: Nodes, visit: (node: Nodes) => void): void {
  visit(node);
  if ('children' in node) for (const child of node.children) walk(child, visit);
}

/** Numbers repeated headings as GitHub does, and ties each footnote reference to its note. */
function annotate(tree: Root): void {
  const taken = new Set<string>();
  const notes = new Map<string, FootnoteDefinition>();
  walk(tree, (node) => {
    if (node.type === 'footnoteDefinition') notes.set(node.identifier, node);
    if (node.type !== 'heading') return;
    const base = anchor(textOf(node));
    let id = base;
    for (let number = 1; taken.has(id); number++) id = `${base}-${number}`;
    taken.add(id);
    node.data = { ...node.data, anchor: id };
  });
  walk(tree, (node) => {
    const definition = node.type === 'footnoteReference' ? notes.get(node.identifier) : undefined;
    if (node.type === 'footnoteReference' && definition) node.data = { ...node.data, definition };
  });
}

/** Replaces reference-style links and images with inline ones, so later stages see one form. */
function inlineReferences(tree: Root): void {
  const definitions = new Map<string, Definition>();
  walk(tree, (node) => {
    if (node.type === 'definition') definitions.set(node.identifier, node);
  });
  walk(tree, (node) => {
    if (node.type !== 'linkReference' && node.type !== 'imageReference') return;
    const definition = definitions.get(node.identifier);
    if (!definition) return;
    Object.assign(node, {
      type: node.type === 'linkReference' ? 'link' : 'image',
      url: definition.url,
      title: definition.title,
    });
  });
}

export function parseDoc(file: string, text: string): Doc {
  const tree = parser.parse(text);
  inlineReferences(tree);
  annotate(tree);
  return { file, text, tree };
}

/** Decodes a URL part, or returns it unchanged when its encoding is broken. */
export function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The path and fragment a link of `doc` points at, in-page links included; null for external ones. */
export function linkTarget(file: string, link: Link): { path: string; fragment: string } | null {
  return link.url.startsWith('#') ? { path: file, fragment: link.url.slice(1) } : resolveLink(file, link.url);
}

/** Every fragment that exists in a file on GitHub. */
export function anchorsOf(doc: Doc): Set<string> {
  const found = new Set<string>();
  walk(doc.tree, (node) => {
    if (node.type === 'heading' && node.data?.anchor) found.add(node.data.anchor);
    if (node.type === 'html') for (const match of node.value.matchAll(/\b(?:id|name)=["']([^"']+)["']/g)) found.add(match[1]!);
  });
  return found;
}

/** The headings of a file that its page on the site shows; see the pages under src/pages. */
function shownAnchors(doc: Doc): Set<string> {
  const nodes = doc.tree.children;
  const shown = new Set<string>();
  const show = (node: RootContent) => {
    if (node.type === 'heading' && node.data?.anchor) shown.add(node.data.anchor);
  };
  // The home page shows none of the README's prose, and the case-study index none of its own.
  if (doc.file === 'README.md' || doc.file === 'case-studies/README.md') return shown;
  if (doc.file === 'databases/README.md') {
    nodes.slice(nodes.findIndex((node) => node.type === 'table') + 1).forEach(show);
  } else if (doc.file.startsWith('case-studies/')) {
    // The timeline and the states table are rebuilt, without the headings inside them.
    let rebuilt = false;
    for (const node of nodes) {
      if (node.type === 'heading' && node.depth === 2) rebuilt = /^(?:Timeline|State per database)/.test(textOf(node));
      if (!rebuilt || (node.type === 'heading' && node.depth <= 2)) show(node);
    }
  } else {
    nodes.forEach(show);
  }
  return shown;
}

/** Marks the links whose fragment only GitHub has, so that they are sent there. */
export function markFragments(docs: Doc[]): void {
  const shown = new Map(docs.map((doc) => [doc.file, shownAnchors(doc)]));
  for (const doc of docs) {
    walk(doc.tree, (node) => {
      if (node.type !== 'link') return;
      const target = linkTarget(doc.file, node);
      const anchors = target?.fragment ? shown.get(target.path) : undefined;
      if (anchors && !anchors.has(safeDecode(target!.fragment))) node.data = { ...node.data, offSite: true };
    });
  }
}

/** Resolves a Markdown link to a repository path; null for external links and in-page anchors. */
export function resolveLink(fromFile: string, url: string): { path: string; fragment: string } | null {
  if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url) || url === '') return null;
  const [target = '', fragment = ''] = url.split('#', 2);
  // A badly encoded link stays as written; no file has that name, so it is reported as broken.
  const clean = safeDecode(target.split('?')[0] ?? '');
  const joined = clean.startsWith('/') ? clean.slice(1) : path.posix.join(path.posix.dirname(fromFile), clean);
  return { path: path.posix.normalize(joined).replace(/\/$/, ''), fragment };
}

export function loadCorpus(root: string): Corpus {
  const read = (file: string): Doc => {
    const full = path.join(root, file);
    if (!existsSync(full)) throw new Error(`Missing file: ${full}`);
    return parseDoc(file, readFileSync(full, 'utf8').replace(/\r\n?/g, '\n'));
  };
  const pages = (folder: string): Doc[] =>
    readdirSync(path.join(root, folder))
      .filter((name) => name.endsWith('.md') && name !== 'README.md' && name !== 'TEMPLATE.md')
      .sort()
      .map((name) => read(`${folder}/${name}`));
  const readme = read('README.md');
  const contributing = read('CONTRIBUTING.md');
  const databaseIndex = read('databases/README.md');
  const caseStudyIndex = read('case-studies/README.md');
  const databases = pages('databases');
  const caseStudies = pages('case-studies');
  markFragments([readme, contributing, databaseIndex, caseStudyIndex, ...databases, ...caseStudies]);
  return {
    root,
    readme,
    contributing,
    databaseIndex,
    caseStudyIndex,
    databases,
    caseStudies,
    exists: (file) => !file.startsWith('..') && existsSync(path.join(root, file)),
  };
}
