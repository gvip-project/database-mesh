/**
 * The story a case study tells under "## The story": what the home page shows about one record.
 * Nothing about any record is written here; every word about it comes from its page.
 */
import type { List, Nodes, PhrasingContent, RootContent, Table, TableCell } from 'mdast';
import { textOf, type Doc } from './corpus.ts';
import { FIELDS } from './effects.ts';
import type { Report } from './mesh.ts';
import type {
  CaseStudy,
  FieldId,
  Mesh,
  Mistake,
  RecordCell,
  RecordState,
  Section,
  SourceRef,
  Status,
  Story,
  StoryStep,
} from './model.ts';
import { links, refOf, tableRows } from './names.ts';

/** How each state of a record's field is shown. Colour is never the only signal. */
export const RECORD_STATES: Record<RecordState, { label: string; symbol: string }> = {
  present: { label: 'Present', symbol: '✓' },
  empty: { label: 'Empty', symbol: '○' },
  wrong: { label: 'Wrong', symbol: '✕' },
  sidelined: { label: 'Sidelined', symbol: '↷' },
  undocumented: { label: 'Not documented', symbol: '–' },
};

export const CHANGED = { label: 'Changed in this step', symbol: '●' };

export const STATUS_LABELS: Record<Status | 'none', { label: string; symbol: string }> = {
  OK: { label: 'OK', symbol: '✓' },
  DEGRADED: { label: 'Degraded', symbol: '!' },
  DILUTED: { label: 'Diluted', symbol: '≈' },
  MISSING: { label: 'Missing', symbol: '○' },
  none: { label: 'Not documented', symbol: '–' },
};

/** The first study, in the order of the index, that tells its record step by step. */
export const featuredStudy = (mesh: Pick<Mesh, 'caseStudies'>): CaseStudy | undefined =>
  mesh.caseStudies.find((study) => study.story);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** An ISO date or month spelled out; anything else as written. */
export function displayDate(text: string): string {
  const [, year, month, day] = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(text) ?? [];
  const name = MONTHS[Number(month) - 1];
  if (!name) return text;
  return day ? `${Number(day)} ${name} ${year}` : `${name} ${year}`;
}

export function stoodHeading(asOf: string | undefined): string {
  if (!asOf) return 'Where the record stood';
  const date = displayDate(asOf);
  const month = MONTHS.some((name) => new RegExp(`^${name} \\d{4}$`).test(date));
  return `Where the record stood ${month ? 'in' : 'as of'} ${date}`;
}

/** The first ordered list under "Adding a database page" in CONTRIBUTING.md. */
export function contributionSteps(doc: Doc): List | undefined {
  const nodes = doc.tree.children;
  const at = nodes.findIndex((node) => node.type === 'heading' && textOf(node) === 'Adding a database page');
  const heading = nodes[at];
  if (heading?.type !== 'heading') return undefined;
  for (const node of nodes.slice(at + 1)) {
    if (node.type === 'heading' && node.depth <= heading.depth) return undefined;
    if (node.type === 'list' && node.ordered) return node;
  }
  return undefined;
}

type Fault = (node: { position?: RootContent['position'] } | undefined, message: string, code?: string) => void;
type Named = (cell: RootContent | undefined) => { name: string; node?: string };

/** Markup that changes how words look, not what they say. */
const WEIGHT = new Set(['text', 'strong', 'emphasis']);
const WORDS = new Set([...WEIGHT, 'inlineCode', 'break']);
/** A table may name a database by linking to its page. */
const NAMES = new Set([...WORDS, 'link', 'linkReference']);

const isComment = (html: string) => /^\s*(?:<!--(?:(?!-->)[\s\S])*-->\s*)+$/.test(html);

/** Whether text alone says what `nodes` say: a strike, a link or a note would be lost, and its meaning with it. */
const readsAsText = (nodes: Nodes[], allowed: ReadonlySet<string>): boolean =>
  nodes.every((node) =>
    node.type === 'html'
      ? isComment(node.value)
      : allowed.has(node.type) && (!('children' in node) || readsAsText(node.children, allowed)),
  );

/** The text of a node the site shows as text alone. */
function plainText(node: Extract<Nodes, { children: unknown[] }> | undefined, fault: Fault, allowed = WORDS): string {
  const text = textOf(node);
  if (node && !readsAsText(node.children, allowed)) {
    fault(node, `"${text}" is read as plain text; write it without strike-through, links, footnotes or HTML.`);
  }
  return text;
}

/** The HTML among `nodes` that is more than a comment. The site drops HTML, and so what it says or takes back. */
const htmlIn = (nodes: Nodes[]): Nodes[] =>
  nodes.flatMap((node) => {
    if (node.type === 'html') return isComment(node.value) ? [] : [node];
    return 'children' in node ? htmlIn(node.children) : [];
  });

/**
 * The home page also shows the date in the heading of "State per database" and the name in each of its rows.
 */
export function checkStates(doc: Doc, section: Section, report: Report): void {
  const fault: Fault = (node, message, code = 'story-format') => report('error', code, refOf(doc, node), message);
  const heading = doc.tree.children.find(
    (node) => node.type === 'heading' && node.position?.start.line === section.ref.startLine,
  );
  if (heading?.type === 'heading') plainText(heading, fault);
  for (const row of section.nodes.flatMap((node) => tableRows(node))) plainText(row.children[0], fault, NAMES);
}

/** What says nothing to a reader of the page: comments and definitions. */
const silent = (node: RootContent) =>
  node.type === 'html' || node.type === 'definition' || node.type === 'footnoteDefinition';

const isHeadline = (node: RootContent) => {
  if (node.type !== 'paragraph') return false;
  const children = node.children.filter((child) => child.type !== 'html');
  return children.length === 1 && children[0]!.type === 'strong';
};

interface Part {
  heading: RootContent;
  title: string;
  nodes: RootContent[];
}

/** The nodes before the first "###" heading, and what each such heading holds. */
function split(nodes: RootContent[], fault: Fault): { opening: RootContent[]; parts: Part[] } {
  const opening: RootContent[] = [];
  const parts: Part[] = [];
  for (const node of nodes.filter((child) => !silent(child))) {
    if (node.type === 'heading' && node.depth === 3) parts.push({ heading: node, title: plainText(node, fault), nodes: [] });
    else (parts.at(-1)?.nodes ?? opening).push(node);
  }
  return { opening, parts };
}

function readOpening(nodes: RootContent[], section: RootContent | undefined, fault: Fault) {
  const [first, ...rest] = nodes;
  const headline = first?.type === 'paragraph' && isHeadline(first) ? plainText(first, fault) : '';
  if (!headline) fault(section, 'The story needs a headline: one line in bold, before anything else.');
  const after = headline ? rest : nodes.filter((node) => !isHeadline(node));
  const lead = after.filter((node) => node.type === 'paragraph');
  if (!lead.length) fault(section, 'The story needs a lead: a sentence or two after the headline.');
  const tables = after.filter((node) => node.type === 'table');
  for (const node of after) {
    if (node.type !== 'paragraph' && node !== tables[0]) {
      fault(node, 'The story opens with a headline, a lead and one table of facts; nothing else would be shown.');
    }
  }
  const facts: Story['facts'] = (tables[0] ? tableRows(tables[0]) : []).map((row) => [
    plainText(row.children[0], fault),
    row.children[1]?.children ?? [],
  ]);
  if (facts.length < 1 || facts.length > 4) {
    fault(tables[0] ?? section, `The story needs one to four facts in a table, not ${facts.length}.`);
  }
  return { headline, lead, facts };
}

const STATE_WORDS = new Map(
  (Object.keys(RECORD_STATES) as RecordState[]).map((state) => [RECORD_STATES[state].label.toLowerCase(), state]),
);

/** Splits a cell at its first colon: the state word before it, the value after it. */
function splitCell(nodes: PhrasingContent[]): { word: PhrasingContent[]; value: PhrasingContent[] } {
  const word: PhrasingContent[] = [];
  for (const [index, node] of nodes.entries()) {
    const rest = nodes.slice(index + 1);
    if (node.type === 'text' && node.value.includes(':')) {
      const at = node.value.indexOf(':');
      const after = node.value.slice(at + 1).trimStart();
      return {
        word: [...word, { type: 'text', value: node.value.slice(0, at) }],
        value: [...(after ? [{ type: 'text' as const, value: after }] : []), ...rest],
      };
    }
    if (node.type === 'strong' && textOf(node).includes(':')) {
      const inner = splitCell(node.children);
      return { word: [...word, { ...node, children: inner.word }], value: [...inner.value, ...rest] };
    }
    word.push(node);
  }
  return { word, value: [] };
}

function readCell(field: FieldId, cell: TableCell | undefined, fault: Fault, row: RootContent): RecordCell {
  const all = cell?.children ?? [];
  const children = all.filter((child) => !(child.type === 'html' && isComment(child.value)));
  const { word, value } = splitCell(children);
  const text = textOf({ type: 'paragraph', children: word });
  const state = STATE_WORDS.get(text.toLowerCase());
  const bold = children[0]?.type === 'strong';
  const unknown: RecordCell = { field, state: 'undocumented', value: [], changed: false };
  if (!state || !readsAsText(word, WEIGHT)) {
    const message = state
      ? `The state "${text}" is struck out, linked, annotated or in code or HTML; write the word alone, in bold for a change.`
      : `"${text}" is not a record state; use Present, Empty, Wrong, Sidelined or Not documented.`;
    fault(row, message, 'unknown-record-state');
    return unknown;
  }
  if (bold && state === 'undocumented') {
    fault(row, 'A bold "Not documented" cannot be a change: what is not documented is not known to have changed.');
    return unknown;
  }
  return { field, state, value, changed: bold };
}

interface Row {
  date: string;
  name: string;
  node?: string;
  record: RecordCell[];
  sources: StoryStep['sources'];
}

/** The one table a "###" part holds. */
function onlyTable(part: Part, fault: Fault): Table | undefined {
  const table = part.nodes.find((node) => node.type === 'table');
  if (!table) fault(part.heading, `"${part.title}" needs a table.`);
  for (const node of part.nodes) {
    if (node !== table) fault(node, `"${part.title}" holds only its table; anything else would not be shown.`);
  }
  return table;
}

function readStates(table: Table, timeline: CaseStudy['timeline'], named: Named, fault: Fault): Row[] {
  const [header, ...rows] = table.children;
  const names = header?.children.map((cell) => plainText(cell, fault)) ?? [];
  if (names[0] !== 'Step' || names[1] !== 'Date' || names[2] !== 'Database') {
    fault(header, 'The state table starts with the columns "Step", "Date" and "Database".');
  }
  const columns: { at: number; field: FieldId }[] = [];
  for (const [at, name] of names.entries()) {
    if (at < 3) continue;
    const field = FIELDS.find((candidate) => candidate.label === name);
    if (!field) {
      fault(header, `"${name}" is not a field; use ${FIELDS.map((candidate) => candidate.label).join(', ')}.`);
    } else if (columns.some((column) => column.field === field.id)) {
      fault(header, `The state table has the column "${name}" twice.`);
    } else {
      columns.push({ at, field: field.id });
    }
  }
  const cells = rows.map((row) => {
    const step = plainText(row.children[0], fault);
    const date = plainText(row.children[1], fault);
    plainText(row.children[2], fault, NAMES);
    return { row, step, date, database: named(row.children[2]) };
  });
  const place = (date: string, database: { name: string; node?: string }) =>
    JSON.stringify([date, database.node ?? database.name]);
  const places = cells.map(({ date, database }) => place(date, database));
  return cells.map(({ row, step, date, database }, index) => {
    if (step !== String(index + 1)) fault(row, `The state table has one row per step, in order: expected step ${index + 1}, not "${step}".`);
    const events = timeline.filter((candidate) => place(candidate.date, candidate) === places[index]);
    // A date and database may have several events: only their order tells them apart.
    const steps = places.filter((other) => other === places[index]).length;
    const nth = places.slice(0, index).filter((other) => other === places[index]).length;
    const event = events.length === 1 ? events[0] : events.length === steps ? events[nth] : undefined;
    if (!events.length) {
      fault(row, `No Timeline row has the date ${date} at ${database.name}.`, 'story-step-not-in-timeline');
    } else if (!event) {
      const message = `The Timeline has ${events.length} rows for ${date} at ${database.name} and the story has ${steps} ${steps === 1 ? 'step' : 'steps'} there, so which row a step cites is not known; put them in one row, or tell each in its own step.`;
      fault(row, message, 'story-step-ambiguous');
    }
    return {
      date,
      ...database,
      record: columns.map(({ at, field }) => readCell(field, row.children[at], fault, row)),
      sources: (event?.event ?? []).flatMap((node) => links(node)),
    };
  });
}

function readMistakes(table: Table, fault: Fault): Story['mistakes'] {
  const found: Partial<Record<string, Mistake>> = {};
  for (const row of tableRows(table)) {
    const kind = plainText(row.children[0], fault);
    if (kind !== 'Over-reports' && kind !== 'Misses') {
      fault(row, `"${kind}" is not a mistake; the rows are "Over-reports" and "Misses".`);
      continue;
    }
    if (found[kind]) fault(row, `There is more than one "${kind}" row.`);
    const statement = row.children[1]?.children ?? [];
    const figure = plainText(row.children[2], fault);
    if (!textOf(row.children[1]) || !figure) fault(row, `The "${kind}" row needs a statement and a figure.`);
    // The figure is drawn very large.
    if (kind === 'Misses' && [...figure].length > 8) fault(row, `The "Misses" figure has at most 8 characters, not "${figure}".`);
    found[kind] = { statement, figure };
  }
  const { 'Over-reports': over, Misses: misses } = found;
  for (const [kind, mistake] of [['Over-reports', over], ['Misses', misses]] as const) {
    if (!mistake) fault(table, `"Opposite mistakes" needs one "${kind}" row.`);
  }
  return over && misses ? { over, misses } : undefined;
}

/**
 * Reads "## The story". Every fault is reported with its line; a section in prose alone
 * means the record is not told step by step.
 */
export function readStory(
  doc: Doc,
  section: Section,
  timeline: CaseStudy['timeline'],
  named: Named,
  report: Report,
): Story | undefined {
  if (!section.nodes.some((node) => isHeadline(node) || node.type === 'table' || (node.type === 'heading' && node.depth === 3))) {
    return undefined;
  }
  const at = (ref: SourceRef) => ({ position: { start: { line: ref.startLine, column: 1 }, end: { line: ref.startLine, column: 1 } } });
  const fault: Fault = (node, message, code = 'story-format') => report('error', code, refOf(doc, node), message);
  const heading = at(section.ref) as RootContent;

  const lines = new Set<number>();
  for (const node of htmlIn(section.nodes)) {
    const { startLine } = refOf(doc, node);
    if (!lines.has(startLine)) fault(node, 'The site drops HTML, and what it holds or takes back with it; write it in Markdown.');
    lines.add(startLine);
  }

  const { opening, parts } = split(section.nodes, fault);
  const { headline, lead, facts } = readOpening(opening, heading, fault);

  const steps: Part[] = [];
  let states: Part | undefined;
  let mistaken: Part | undefined;
  let expected = 1;
  for (const part of parts) {
    const [, number, title] = /^Step (\d+):\s*(.*)$/.exec(part.title) ?? [];
    if (number !== undefined) {
      if (Number(number) !== expected) fault(part.heading, `Step ${expected} is missing: number the steps from 1 without gaps.`);
      expected = Number(number) + 1;
      if (!title) fault(part.heading, `Step ${number} has no heading.`);
      if (!part.nodes.length) fault(part.heading, `Step ${number} has no text.`);
      steps.push({ ...part, title: title ?? '' });
    } else if (part.title === 'The record at each step' && !states) {
      states = part;
    } else if (part.title === 'Opposite mistakes' && !mistaken) {
      mistaken = part;
    } else {
      fault(part.heading, `"${part.title}" is not a part of the story, or appears twice.`);
    }
  }
  if (steps.length < 2) fault(heading, `The story needs at least two steps, not ${steps.length}.`);

  if (!states) fault(heading, 'The story needs a table under "### The record at each step".');
  const table = states && onlyTable(states, fault);
  const rows = table ? readStates(table, timeline, named, fault) : [];
  if (table && rows.length !== steps.length) {
    fault(table, `The state table needs one row per step: ${steps.length}, not ${rows.length}.`);
  }

  const mistakeTable = mistaken && onlyTable(mistaken, fault);
  const mistakes = mistakeTable && readMistakes(mistakeTable, fault);

  const seen = new Set<string>();
  return {
    headline,
    lead,
    facts,
    steps: steps.map((part, index) => {
      const row = rows[index] ?? { date: '', name: '', record: [], sources: [] };
      const database = row.node ?? row.name;
      const turn = index === 0 ? 'start' : seen.has(database) ? 'again' : 'arrival';
      seen.add(database);
      return { ...row, heading: part.title, turn, body: part.nodes, ref: refOf(doc, part.heading) };
    }),
    ...(mistakes && { mistakes }),
    ref: section.ref,
  };
}
