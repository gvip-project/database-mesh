import type { Effect, Evidence, FieldCell, FieldId, SourceKind, Statement } from './model.ts';

export const SOURCE_ORDER: readonly SourceKind[] = ['master', 'local-from', 'local-to', 'feeds', 'ingests'];

/** How each effect is shown. Colour is never the only signal. */
export const EFFECTS: Record<Effect | 'none', { label: string; symbol: string }> = {
  kept: { label: 'Carried', symbol: '=' },
  added: { label: 'Added', symbol: '+' },
  altered: { label: 'Narrowed or changed', symbol: '~' },
  filtered: { label: 'Acts as a filter', symbol: '▽' },
  dropped: { label: 'Dropped', symbol: '✕' },
  absent: { label: 'Not carried', symbol: '∅' },
  mentioned: { label: 'Mentioned, effect not stated', symbol: '?' },
  none: { label: 'Not documented', symbol: '–' },
};

export interface Field {
  id: FieldId;
  label: string;
  /** Wording that names the field, shown on the contribute page. */
  examples: string[];
  pattern: RegExp;
}

export const FIELDS: readonly Field[] = [
  { id: 'title', label: 'Title', examples: ['title'], pattern: /\btitles?\b/gi },
  {
    id: 'package',
    label: 'Package coordinates',
    examples: ['package coordinates', 'software identifiers', 'packageName', 'package entry', 'package-less', 'package-level', 'affected data', 'PURL'],
    pattern:
      /\b(?:(?:package[ -])?coordinates|software identifiers?|packageName|package entr(?:y|ies)|package-less|package-level|affected data|PURLs?)\b/gi,
  },
  { id: 'cpe', label: 'CPE', examples: ['CPE'], pattern: /\bCPEs?\b/gi },
  { id: 'cvss', label: 'CVSS', examples: ['CVSS', 'score'], pattern: /\b(?:CVSS|scores?)\b/gi },
  {
    id: 'ranges',
    label: 'Version ranges',
    examples: ['version ranges', 'affected ranges', 'commit ranges', 'Git ranges'],
    pattern: /\b(?:(?:(?:version|affected|commit|Git)[ -]+)+ranges?|ranges)\b/gi,
  },
  {
    id: 'exploitation',
    label: 'Exploitation status',
    examples: ['KEV status', 'KEV', 'exploitation status', 'exploitation evidence', 'exploitation flag', 'exploitability evidence', 'exploited-in-the-wild'],
    // "KEV" alone is the database's name; it means the status only as an item of a comma list.
    pattern:
      /\b(?:KEV status|exploitation (?:status|evidence|flag)|exploitability evidence|exploited[- ]in[- ]the[- ]wild)\b|(?<=,\s*)KEV(?=\s*(?:,|\(|$)|\s+and\b)|(?<=^)KEV(?=\s*,)/gi,
  },
  { id: 'review', label: 'Review', examples: ['reviewed', 'unreviewed', 'review'], pattern: /\b(?:un)?review(?:ed|s)?\b/gi },
];

/** Fields where "only" or "ignored" means records are filtered, not that a value changes. */
const STATUS_FIELDS: ReadonlySet<FieldId> = new Set(['review', 'exploitation']);

export interface Cue {
  effect: 'absent' | 'dropped' | 'kept' | 'added' | 'altered' | 'only' | 'skip';
  /** Whether the cue governs the terms after it or the terms before it. */
  direction: 'follows' | 'precedes' | 'either';
  /** "…" stands for any words; the cue then sits at what comes after it. */
  words: string[];
}

export const CUES: readonly Cue[] = [
  { effect: 'absent', direction: 'follows', words: ['already lost', 'no longer', 'without', 'lack', 'lacks', 'lacking', 'lack of', 'no'] },
  { effect: 'absent', direction: 'either', words: ['missing', 'absent', 'unavailable', 'empty'] },
  {
    effect: 'dropped',
    direction: 'follows',
    words: [
      'drop', 'drops', 'dropping', 'discard', 'discards', 'discarding', 'strip', 'strips', 'stripping',
      'remove', 'removes', 'removing', 'omit', 'omits', 'omitting', 'lose', 'loses', 'losing', 'loss of',
      'delete', 'deletes', 'deleting', 'withhold', 'withholds', 'withholding',
    ],
  },
  {
    effect: 'dropped',
    direction: 'precedes',
    words: ['dropped', 'discarded', 'stripped', 'removed', 'omitted', 'deleted', 'withheld', 'lost', 'loss', 'is lost', 'are lost'],
  },
  {
    effect: 'kept',
    direction: 'follows',
    words: [
      'preserve', 'preserves', 'preserving', 'restore', 'restores', 'restoring', 'contain', 'contains', 'containing',
      'carry', 'carries', 'carrying', 'keep', 'keeps', 'keeping', 'retain', 'retains', 'retaining',
    ],
  },
  {
    effect: 'kept',
    direction: 'precedes',
    words: [
      'preserved', 'restored', 'contained', 'carried', 'kept', 'retained', 'mirrored', 'enter', 'enters', 'as-is', 'wholesale',
      'unchanged', 'unaltered',
    ],
  },
  {
    effect: 'altered',
    direction: 'follows',
    words: [
      'alter', 'alters', 'altering', 'change', 'changes', 'changing', 'corrupt', 'corrupts', 'corrupting',
      'truncate', 'truncates', 'truncating', 'overwrite', 'overwrites', 'overwriting', 'replace', 'replaces', 'replacing',
      'rewrite', 'rewrites', 'rewriting', 'narrow', 'narrows', 'narrowing', 'convert', 'converts', 'converting',
    ],
  },
  {
    effect: 'altered',
    direction: 'precedes',
    words: ['altered', 'changed', 'corrupted', 'truncated', 'overwritten', 'replaced', 'rewritten', 'narrowed', 'converted'],
  },
  { effect: 'added', direction: 'follows', words: ['add', 'adds', 'adding', 'backfills', 'backfilling', 'mapped to', 'mapping … to'] },
  { effect: 'added', direction: 'precedes', words: ['added', 'backfill', 'backfilled', 'authored', 'unless already present'] },
  { effect: 'only', direction: 'follows', words: ['only at'] },
  { effect: 'only', direction: 'precedes', words: ['only', 'subset'] },
  { effect: 'skip', direction: 'follows', words: ['ignore', 'ignores', 'ignoring', 'skip', 'skips', 'skipping', 'exclude', 'excludes', 'excluding'] },
  { effect: 'skip', direction: 'precedes', words: ['ignored', 'skipped', 'excluded'] },
];

/**
 * Words that turn a statement around and that no cue reads. A clause with one states no effect,
 * so that nothing is ever published as the reverse of what the page says.
 */
const NEGATORS =
  /\b(?:not|never|neither|nor|none|nothing|cannot|except|apart from|other than|instead of|rather than|fails? to|failed to|unable to|stops?|stopped|ceased?)\b|n['’]t\b|\bnon-/gi;

/** The cues that also turn a following cue around: "no longer drops", "without adding". */
const TURNS = /^(?:no|no\s+longer|without)$/i;

/** What may stand between such a word and the cue, besides field names: "no CVSS or CPE is lost". */
const FILLER = /^(?:\s|\b(?:or|and|is|are|was|were|be|been|being|gets?|got|has|have|had|values?|data|information)\b)*$/i;

/**
 * The only words, besides field names, cues and database names, that may stand around a field
 * that no cue describes if it is to count as carried. Any other word may say what happens to it.
 */
export const NEUTRAL_WORDS: readonly string[] = [
  'a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'to', 'from', 'by', 'for', 'with', 'as', 'at', 'via', 'through', 'into', 'per',
  'it', 'its', 'itself', 'they', 'their', 'them', 'these', 'those', 'this', 'that', 'which', 'who', 'how', 'where', 'when',
  'is', 'are', 'be', 'been', 'being', 'was', 'were', 'has', 'have', 'also', 'all', 'every', 'each', 'both', 'any', 'same', 'own',
  'advisory', 'advisories', 'record', 'records', 'entry', 'entries', 'data', 'information', 'value', 'values', 'field', 'fields',
  'database', 'databases', 'format', 'container', 'containers', 'importer', 'importers', 'analyst', 'analysts', 'analysis',
  'feed', 'feeds', 'status', 'evidence', 'level', 'applicability', 'granularity',
  'aggregated', 'based', 'provided', 'published', 'ingested', 'ingests', 'imported', 'imports', 'auto', 'import',
  'included', 'include', 'includes', 'consumes', 'reach', 'reaches', 'originates', 'emits', 'conversion',
  'daily', 'hourly', 'weekly',
  'Vulnrichment',
];

const NEUTRAL = new Set(NEUTRAL_WORDS.map((word) => word.toLowerCase()));

/** Short capitals ("NVD", "CNAs") and inner capitals ("GitHub", "packageURL") are names; numbers say nothing. */
const NAME = /^(?:\p{Lu}[\p{Lu}\p{N}]{1,4}s?|\p{L}*\p{Ll}\p{Lu}\p{L}*|\p{N}+)$/u;

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');

const CUE_PATTERNS = CUES.flatMap((cue) =>
  cue.words.map((word) => {
    const [head = '', tail] = word.split(' … ');
    const source =
      tail === undefined ? `\\b(${escape(head)})(?![\\w-])` : `\\b${escape(head)}\\b[^.;]*?\\b(${escape(tail)})\\b`;
    return { cue, pattern: new RegExp(source, 'gid') };
  }),
);

interface Span {
  start: number;
  end: number;
}

/** Keeps the longest of any overlapping matches, in text order. */
function withoutOverlaps<T extends Span>(spans: T[]): T[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  return sorted.filter((span, index) => !sorted.slice(0, index).some((other) => other.end > span.start));
}

function findCues(clause: string) {
  return withoutOverlaps(
    CUE_PATTERNS.flatMap(({ cue, pattern }) =>
      [...clause.matchAll(pattern)].map((match) => {
        const [start, end] = match.indices![1]!;
        return { start, end, cue };
      }),
    ),
  );
}

const SEPARATORS = /;|[.!?](?=\s|$)|:(?=\s)|\s+but\s+|(?=,\s+(?:which|even|so|and|no matter|not|the)\b)/g;

function clauses(text: string): { start: number; text: string }[] {
  const result: { start: number; text: string }[] = [];
  let start = 0;
  const push = (end: number) => {
    const raw = text.slice(start, end);
    const lead = /^[\s,]*/.exec(raw)?.[0].length ?? 0;
    const clause = raw.slice(lead).replace(/[\s,]+$/, '');
    if (clause) result.push({ start: start + lead, text: clause });
  };
  for (const match of text.matchAll(SEPARATORS)) {
    push(match.index);
    start = match.index + match[0].length;
  }
  push(text.length);
  return result;
}

type Found = ReturnType<typeof findCues>[number];

/** Whether every word of `clause[from, to)` outside the given spans is a neutral word or a name. */
function neutral(clause: string, spans: Span[], from = 0, to = clause.length): boolean {
  let rest = clause;
  for (const { start, end } of spans) rest = rest.slice(0, start) + ' '.repeat(end - start) + rest.slice(end);
  return (rest.slice(from, to).match(/[\p{L}\p{N}]+(?:['’]\p{L}+)*/gu) ?? []).every((found) => {
    const word = found.replace(/['’]s$/i, '');
    return NEUTRAL.has(word.toLowerCase()) || NAME.test(word);
  });
}

/** A part of the text that speaks about what was named before it, not about something new. */
const PRONOUN = /^(?:(?:but|and|so|then)\s+)?(?:it|its|they|them|these|those|this|that)\b/i;

/** The cues of a clause that do not mean what they say: a negated cue, and the word negating it. */
function turnedAround(clause: string, cues: Found[], terms: Span[]): Set<Found> {
  const turned = new Set<Found>();
  for (const negation of cues) {
    if (!TURNS.test(clause.slice(negation.start, negation.end))) continue;
    for (const cue of cues) {
      if (cue.start < negation.end) continue;
      const between = terms.filter((term) => term.start >= negation.end && term.end <= cue.start);
      let gap = clause.slice(negation.end, cue.start);
      for (const term of between) gap = gap.replace(clause.slice(term.start, term.end), ' ');
      if (!between.length || FILLER.test(gap)) turned.add(negation).add(cue);
    }
  }
  return turned;
}

/** Whether a clause has a negation outside every cue. */
const negated = (clause: string, cues: Found[]) =>
  [...clause.matchAll(NEGATORS)].some(
    (match) => !cues.some((cue) => match.index >= cue.start && match.index < cue.end),
  );

export function extractEffects(evidence: Evidence): Statement[] {
  const { text, kind } = evidence;
  // Edge labels, and the opening of a flow bullet, say what is transferred.
  const isLabel = kind === 'master' || kind === 'local-from' || kind === 'local-to';
  const opening = isLabel ? text.length : /;|:|\(|\.(?=\s|$)/.exec(text)?.index ?? text.length;
  const statements = new Map<string, Statement>();
  const list = clauses(text);
  const cuesOf = list.map((clause) => findCues(clause.text));
  const namedIn = list.map((clause) =>
    FIELDS.flatMap((field) =>
      [...clause.text.matchAll(field.pattern)].map((match) => ({
        field,
        word: match[0],
        start: match.index,
        end: match.index + match[0].length,
      })),
    ),
  );
  /** What stands between a part and the one before it. */
  const joint = (index: number) => text.slice(list[index - 1]!.start + list[index - 1]!.text.length, list[index]!.start);
  // A label is all about what is transferred, so each of its parts may speak about the one before.
  const refersBack = (index: number) =>
    (isLabel ? /[:,;.!?]|\bbut\b/ : /[:,]|\bbut\b/).test(joint(index)) || PRONOUN.test(list[index]!.text);
  /** A part without a field that may say what happens to a field named in another part. */
  const qualifies = (index: number) => {
    const part = list[index]!.text;
    if (namedIn[index]!.length) return false;
    if (cuesOf[index]!.some((cue) => cue.cue.effect !== 'kept')) return true;
    // ", so the results are …" is a consequence with its own subject; ", so they are …" is not.
    return (!/^so\s/i.test(part) || PRONOUN.test(part)) && !neutral(part, cuesOf[index]!);
  };
  const qualified = (index: number) => {
    for (let next = index + 1; next < list.length && !namedIn[next]!.length && refersBack(next); next++) {
      if (qualifies(next)) return true;
    }
    // "Dropped: title"
    return index > 0 && joint(index).includes(':') && qualifies(index - 1);
  };
  for (const [index, clause] of list.entries()) {
    const cues = cuesOf[index]!;
    const named = namedIn[index]!;
    const terms = named.map((term) => {
      const before = cues.findLast((cue) => cue.end <= term.start);
      // "CVSS unavailable, CPEs": a cue that reads both ways and follows a field is that field's.
      const governs =
        before &&
        (before.cue.direction === 'follows' ||
          (before.cue.direction === 'either' && !named.some((other) => other.end <= before.start)));
      const found = governs
        ? before
        : cues.find((cue) => cue.start >= term.end && cue.cue.direction !== 'follows');
      return { ...term, found };
    });
    const turned = turnedAround(clause.text, cues, terms);
    const reversed = negated(clause.text, cues);
    const plain = neutral(clause.text, [...named, ...cues]) && !qualified(index);
    // "title frobnicated, CPEs dropped": across a list, a cue reaches a field only over neutral words.
    const reaches = (term: Span, cue: Found) => {
      const [from, to] = cue.start >= term.end ? [term.end, cue.start] : [cue.end, term.start];
      const between = named.filter((other) => other.start >= from && other.end <= to);
      return (
        (!between.length && !/,|\b(?:and|or)\b/i.test(clause.text.slice(from, to))) ||
        neutral(clause.text, [...named, ...cues], from, to)
      );
    };
    // "CPEs replaced by package coordinates": what replaces a field is not said to be carried.
    const replacement = (term: Span) =>
      cues.some(
        (cue) =>
          cue.cue.direction === 'precedes' &&
          cue.cue.effect !== 'kept' &&
          cue.end <= term.start &&
          /^\s*(?:by|with|to|into)\b/i.test(clause.text.slice(cue.end, term.start)),
      );
    // A cue that no field took may be about any of them: "removed the title", "only reviewed advisories".
    const unread = cues.some((cue) => !terms.some((term) => term.found === cue));
    // "The title, and the CPEs are dropped": a bare item of a list whose verb comes in the next part.
    const next = list[index + 1];
    const listItem =
      !cues.length &&
      next !== undefined &&
      /^\s*,/.test(text.slice(clause.start + clause.text.length, next.start + next.text.length)) &&
      cuesOf[index + 1]!.some((cue) => cue.cue.direction === 'precedes' && cue.cue.effect !== 'kept');

    for (const term of terms) {
      const { field, word, start, end, found } = term;
      const status = STATUS_FIELDS.has(field.id);
      const stated = clause.start + start < opening;
      let effect: Effect;
      if (reversed || (found && (turned.has(found) || !reaches(term, found)))) effect = 'mentioned';
      // The absence is part of the word itself.
      else if (/-less$/i.test(word) || /^-(?:less|free)\b/i.test(clause.text.slice(end))) {
        effect = stated ? 'absent' : 'mentioned';
      } else if (/^unreviewed$/i.test(word)) effect = found?.cue.effect === 'skip' ? 'filtered' : 'absent';
      else if (found?.cue.effect === 'only') effect = status ? 'filtered' : 'altered';
      else if (found?.cue.effect === 'skip') effect = status ? 'filtered' : 'dropped';
      else if (found) effect = found.cue.effect;
      else effect = stated && plain && !unread && !listItem && !replacement(term) ? 'kept' : 'mentioned';
      statements.set(`${field.id}|${effect}|${clause.start}`, {
        field: field.id,
        effect,
        quote: clause.text,
        evidence,
      });
    }
  }
  return [...statements.values()];
}

/** Combines the statements about one field of one hop. */
export function foldField(statements: Statement[], field: FieldId): FieldCell {
  const ordered = [...statements].sort(
    (a, b) => SOURCE_ORDER.indexOf(a.evidence.kind) - SOURCE_ORDER.indexOf(b.evidence.kind),
  );
  const effects = [...new Set(ordered.map((statement) => statement.effect).filter((effect) => effect !== 'mentioned'))];
  const [primary = ordered.length ? 'mentioned' : null, ...also] = effects;
  return { field, primary, also, statements: ordered };
}
