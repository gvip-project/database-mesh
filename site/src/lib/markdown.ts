import type { Element, Root as HastRoot } from 'hast';
import type { FootnoteDefinition, Link, Nodes, Root, RootContent } from 'mdast';
import { toString as hastText } from 'hast-util-to-string';
import rehypeSanitize from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import { anchor, resolveLink } from './corpus.ts';
import type { SourceRef } from './model.ts';
import { blobUrl, href, pageRoute } from './urls.ts';

export { anchor };

export interface RenderOptions {
  /** The HTML is shown on another page than the file's own, so in-page links have to leave it. */
  elsewhere?: boolean;
  /** Long identifiers in inline code may break after ":" and "/". */
  identifiers?: boolean;
}

function rewrite({ url, data }: Pick<Link, 'url' | 'data'>, from: string, { elsewhere }: RenderOptions): string {
  if (url.startsWith('#')) {
    if (data?.offSite) return blobUrl(from, url.slice(1));
    const route = elsewhere ? pageRoute(from) : undefined;
    return route === undefined ? url : href(`${route}${url}`);
  }
  const target = resolveLink(from, url);
  if (!target) return url;
  const route = pageRoute(target.path);
  if (route === undefined || data?.offSite) return blobUrl(target.path, target.fragment);
  return href(target.fragment ? `${route}#${target.fragment}` : route);
}

/** Gives the headings, in order, the anchors they have in the whole file. */
function headingAnchors(anchors: (string | undefined)[]) {
  return () => (tree: HastRoot) => {
    let next = 0;
    visit(tree, 'element', (node: Element) => {
      // The footnote section's own heading is not one of the file's.
      if (!/^h[1-6]$/.test(node.tagName) || String(node.properties.id).endsWith('footnote-label')) return;
      node.properties.id = anchors[next++] ?? anchor(hastText(node));
    });
  };
}

/** The sanitiser prefixes footnote ids a second time, which would leave their links pointing nowhere. */
function footnoteIds() {
  return (tree: HastRoot) => {
    visit(tree, 'element', (node: Element) => {
      if (typeof node.properties.id === 'string') {
        node.properties.id = node.properties.id.replace(/^user-content-user-content-/, 'user-content-');
      }
    });
  };
}

/** The notes that `nodes` refer to but do not hold: a footnote is often written at the end of the file. */
function missingNotes(nodes: RootContent[]): FootnoteDefinition[] {
  const present = new Set<Nodes>();
  const wanted = new Set<FootnoteDefinition>();
  const walk = (node: Nodes, seen: (node: Nodes) => void) => {
    seen(node);
    if ('children' in node) for (const child of node.children) walk(child, seen);
  };
  const want = (node: Nodes) => {
    const definition = node.type === 'footnoteReference' ? node.data?.definition : undefined;
    if (!definition || wanted.has(definition)) return;
    wanted.add(definition);
    // A note may itself refer to another.
    walk(definition, want);
  };
  for (const node of nodes) {
    walk(node, (child) => {
      present.add(child);
      want(child);
    });
  }
  return [...wanted].filter((note) => !present.has(note));
}

/** Splits inline code into pieces that the styles keep whole where they can, without changing its text. */
function identifierPieces() {
  return (tree: HastRoot) => {
    visit(tree, 'element', (node: Element, _index, parent) => {
      if (node.tagName !== 'code' || (parent?.type === 'element' && parent.tagName === 'pre')) return;
      const pieces = hastText(node).split(/(?<=[:/])/);
      if (pieces.length < 2) return;
      node.children = pieces.map((value) => ({
        type: 'element',
        tagName: 'span',
        properties: { className: ['piece'] },
        children: [{ type: 'text', value }],
      }));
    });
  };
}

/** Markdown needs a header row; the "At a glance" tables leave it empty. */
function emptyHeaders() {
  return (tree: HastRoot) => {
    visit(tree, 'element', (node: Element, index, parent) => {
      if (node.tagName !== 'thead' || !parent || index === undefined || hastText(node).trim()) return;
      parent.children.splice(index, 1);
      return index;
    });
  };
}

/** mdast to sanitised HTML. Raw HTML in the source is dropped. */
export function renderNodes(nodes: RootContent[], ref: SourceRef, options: RenderOptions = {}): string {
  const root: Root = { type: 'root', children: structuredClone([...nodes, ...missingNotes(nodes)]) };
  const anchors: (string | undefined)[] = [];
  visit(root, (node) => {
    if (node.type === 'link') node.url = rewrite(node, ref.file, options);
    else if (node.type === 'image') node.url = rewrite({ url: node.url }, ref.file, options);
    else if (node.type === 'heading') anchors.push(node.data?.anchor);
  });
  const processor = unified()
    .use(remarkRehype)
    .use(rehypeSanitize)
    .use(options.identifiers ? [identifierPieces] : [])
    .use(footnoteIds)
    .use(headingAnchors(anchors))
    .use(emptyHeaders)
    .use(rehypeStringify);
  return String(processor.stringify(processor.runSync(root) as HastRoot));
}
