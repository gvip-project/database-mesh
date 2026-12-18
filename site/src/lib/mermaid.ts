import { JSDOM } from 'jsdom';
import type { Diagram, SourceRef } from './model.ts';

export class DiagramError extends Error {
  /** Line in the Markdown file. */
  line: number;
  constructor(message: string, line: number) {
    super(message);
    this.line = line;
  }
}

const dom = new JSDOM('<!doctype html><html><body></body></html>');

/**
 * Runs `task` with a browser-like `window` and `document`, then removes them again.
 * Mermaid's sanitiser captures them when it is imported.
 */
async function withDom<T>(task: () => Promise<T>): Promise<T> {
  const globals = globalThis as unknown as Record<string, unknown>;
  const saved = (['window', 'document'] as const).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  globals.window = dom.window;
  globals.document = dom.window.document;
  try {
    return await task();
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globals[name];
    }
  }
}

let loading: Promise<typeof import('mermaid').default> | undefined;
function load() {
  loading ??= import('mermaid').then(({ default: mermaid }) => {
    mermaid.initialize({ startOnLoad: false });
    return mermaid;
  });
  return loading;
}

/** Splits a Mermaid label into its `<br>` separated lines, without markup or entities. */
function labelLines(raw: string): string[] {
  const textarea = dom.window.document.createElement('textarea');
  textarea.innerHTML = raw
    .replace(/<br\s*\/?>|\\n/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    // Mermaid's placeholders for `#35;` and `#quot;` style entities.
    .replace(/ﬂ°°/g, '&#')
    .replace(/ﬂ°/g, '&')
    .replace(/¶ß/g, ';');
  return textarea.value
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const KNOWN_STATUS = /(?:^|:\s)(OK|DEGRADED|DILUTED|MISSING)(?![\w-])/;

/** A known status word, leading a line or following "name:"; else any leading all-caps word. */
function statusOf(lines: string[]): string | undefined {
  const match = (pattern: RegExp) => lines.map((line) => pattern.exec(line)?.[1]).find(Boolean);
  return match(KNOWN_STATUS) ?? match(/^([A-Z]{2,}):/);
}

/** Mermaid strips comments and leading blank lines before parsing; this maps its line back. */
function translate(error: unknown, lead: number, ref: SourceRef): DiagramError {
  const message = error instanceof Error ? error.message : String(error);
  const hash = (error as { hash?: { line?: number; loc?: { first_line?: number } } }).hash;
  // `loc` points at the offending token; `line` can point past it, at the end of the input.
  const parsed = hash?.loc?.first_line ?? (hash?.line === undefined ? undefined : hash.line + 1);
  const relative = parsed === undefined ? 1 : parsed + lead;
  const line = Math.min(ref.startLine + relative, Math.max(ref.startLine, ref.endLine - 1));
  return new DiagramError(message.replace(/on line \d+/, `on line ${line}`), line);
}

async function parse(source: string, ref: SourceRef): Promise<Diagram> {
  // Blank out comments, keeping the line count.
  const code = source.replace(/^[ \t]*%%(?!\{).*$/gm, '');
  const lead = (/^\s*/.exec(code)?.[0].match(/\n/g) ?? []).length;
  return withDom(async () => {
    const mermaid = await load();
    let diagram;
    try {
      // parse() has to run before getDiagramFromText(): it registers the diagram types.
      await mermaid.parse(code);
      diagram = await mermaid.mermaidAPI.getDiagramFromText(code);
    } catch (error) {
      throw translate(error, lead, ref);
    }
    const db = diagram.db as unknown as {
      getVertices(): Map<string, { id: string; text?: string }>;
      getEdges(): { start: string; end: string; text: string; stroke: string; type?: string }[];
      getSubGraphs(): { id: string; title: string; nodes: string[] }[];
    };
    if (!diagram.type.startsWith('flowchart')) {
      throw new DiagramError(`Expected a flowchart, found "${diagram.type}"`, ref.startLine + 1 + lead);
    }
    const subgraphs = db.getSubGraphs();
    const subgraphIds = new Set(subgraphs.map((subgraph) => subgraph.id));
    return {
      groups: subgraphs.map((subgraph) => ({ id: subgraph.id, title: labelLines(subgraph.title).join(' ') })),
      nodes: [...db.getVertices().values()]
        .filter((vertex) => !subgraphIds.has(vertex.id))
        .map((vertex) => {
          const lines = labelLines(vertex.text ?? vertex.id);
          const status = statusOf(lines);
          const group = subgraphs.find((subgraph) => subgraph.nodes.includes(vertex.id))?.id;
          return { id: vertex.id, lines, ...(group && { group }), ...(status && { status }) };
        }),
      // Invisible links only steer the layout.
      edges: db
        .getEdges()
        .filter((edge) => edge.stroke !== 'invisible')
        .map((edge) => ({
          from: edge.start,
          to: edge.end,
          label: labelLines(edge.text ?? '').join(' '),
          dashed: edge.stroke === 'dotted',
          // Without an arrow head nothing is said to flow.
          ...(!edge.type?.includes('arrow_point') && { headless: true }),
        })),
      ref,
    };
  });
}

// One parse at a time: Mermaid's parser and the globals above are shared.
let queue: Promise<unknown> = Promise.resolve();

export function parseFlowchart(source: string, ref: SourceRef): Promise<Diagram> {
  const result = queue.then(() => parse(source, ref));
  queue = result.catch(() => undefined);
  return result;
}
