import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseDoc, textOf, type Corpus } from '../src/lib/corpus.ts';
import { buildMesh } from '../src/lib/mesh.ts';
import type { Mesh, Problem, Story } from '../src/lib/model.ts';
import { contributionSteps, displayDate, featuredStudy, stoodHeading } from '../src/lib/story.ts';
import { FIXTURE, fixture, patch } from './helpers.ts';

const STUDY = 'case-studies/cve-2026-50628-cxf.md';

let mesh: Mesh;
let problems: Problem[];
let story: Story;
beforeAll(async () => {
  ({ mesh, problems } = await buildMesh(fixture()));
  story = featuredStudy(mesh)!.story!;
});

const text = (nodes: Story['lead']) => nodes.map((node) => textOf(node)).join(' ').replace(/\s+/g, ' ').trim();

/** The story of the CXF study after `from` is replaced by `to`, and the errors that follow. */
async function edited(...swaps: [string, string][]) {
  const corpus = swaps.reduce((current: Corpus, [from, to]) => patch(current, STUDY, from, to), fixture());
  const result = await buildMesh(corpus);
  const lines = corpus.caseStudies[0]!.text.split('\n');
  return {
    story: result.mesh.caseStudies[0]!.story,
    errors: result.problems.filter((problem) => problem.severity === 'error'),
    /** The 1-based line that holds `part`, in the story. */
    line: (part: string) => {
      const from = lines.findIndex((line) => line === '## The story');
      return lines.findIndex((line, index) => index >= from && line.includes(part)) + 1;
    },
  };
}

describe('the story of the CXF study', () => {
  it('the featured story holds the headline, facts, steps and mistakes', () => {
    expect(problems.filter((problem) => problem.severity === 'error')).toEqual([]);
    expect(story.headline).toBe('CVE-2026-50628 affects one artifact. Five databases disagree about it.');
    expect(text(story.lead)).toBe('This is what happened to one real record between June and August 2026.');
    expect(story.facts.map(([name, value]) => [name, text(value)])).toEqual([
      ['Affected', 'org.apache.cxf:cxf-rt-rs-security-oauth2'],
      ['CVSS', '9.8'],
      ['Published', '12 June 2026'],
    ]);
    expect(story.steps.map((step) => step.heading)).toEqual([
      'MITRE publishes the record with exact Maven coordinates',
      'NVD receives a nearly empty record',
      'GitHub imports the gap',
      'NVD adds a CPE that is too wide',
      'The package name returns, but not where scanners look',
      'Two months later, GitHub still has a stub',
    ]);
    for (const step of story.steps) {
      expect(text(step.body).split(' ').length, step.heading).toBeGreaterThan(10);
      expect(text(step.body).split(' ').length, step.heading).toBeLessThanOrEqual(65);
    }
    expect(text(story.mistakes!.over.statement)).toBe('A scanner keyed on NVD over-reports.');
    expect(story.mistakes!.over.figure).toBe('dozens of artifacts');
    expect(text(story.mistakes!.misses.statement)).toBe('A scanner keyed on GitLab misses a 9.8.');
    expect(story.mistakes!.misses.figure).toBe('9.8');
  });

  it('the state table holds what the page states, and marks what each step changed', () => {
    const rows = story.steps.map((step) => [
      step.date,
      step.name,
      step.node,
      ...step.record.map((cell) => `${cell.changed ? '*' : ''}${cell.state}${cell.value.length ? `: ${text(cell.value)}` : ''}`),
    ]);
    const artifact = 'org.apache.cxf:cxf-rt-rs-security-oauth2';
    const cpe = 'cpe:2.3:a:apache:cxf';
    const u = 'undocumented';
    expect(story.steps[0]!.record.map((cell) => cell.field)).toEqual(['title', 'package', 'cpe', 'cvss', 'ranges']);
    expect(rows).toEqual([
      ['2026-06-12', 'MITRE', 'mitre-cve', 'present', `present: ${artifact}`, u, u, u],
      ['2026-06-12', 'NVD', 'nvd', '*empty', '*empty', u, u, u],
      ['2026-06-12', 'GitHub', 'github-advisories', 'empty', 'empty', u, u, 'empty'],
      ['2026-06-15', 'NVD', 'nvd', u, 'empty', `*wrong: ${cpe}`, u, u],
      ['2026-06-17', 'NVD', 'nvd', u, '*sidelined: only in the affected pass-through field', `wrong: ${cpe}`, '*present: 9.8', u],
      ['2026-08', 'GitHub', 'github-advisories', 'empty', 'empty', u, u, 'empty'],
    ]);
  });

  it('tells a move to another database from a change inside one', () => {
    expect(story.steps.map((step) => step.turn)).toEqual(['start', 'arrival', 'arrival', 'again', 'again', 'again']);
  });

  it('takes the sources of a step from its Timeline row', () => {
    expect(story.steps[0]!.sources.map((link) => textOf(link))).toEqual(['cvelistV5 record', 'cve.org']);
    expect(story.steps[3]!.sources.map((link) => link.url)).toEqual([expect.stringContaining('c8e589f587fe')]);
    expect(story.steps[2]!.sources).toEqual([]);
  });
});

describe('the Timeline rows of a step', () => {
  const event = (date: string) => `| ${date} | [NVD](../databases/nvd.md) | Unrelated ([unrelated evidence](https://example.org/x)) |`;
  const timelineRow = '| 2026-06-15 | [NVD](../databases/nvd.md) | Analysis';

  it('cites no row when more rows than steps share a date and database', async () => {
    const result = await edited([timelineRow, `${event('2026-06-15')}\n${timelineRow}`]);
    expect(result.errors).toEqual([
      expect.objectContaining({
        code: 'story-step-ambiguous',
        message: expect.stringContaining('2 rows for 2026-06-15 at NVD and the story has 1 step there'),
        ref: expect.objectContaining({ file: STUDY, startLine: result.line('| 4 | 2026-06-15 |') }),
      }),
    ]);
    expect(result.story!.steps[3]!.sources).toEqual([]);
  });

  it('matches as many steps as rows in Timeline order', async () => {
    const result = await edited([timelineRow, timelineRow.replace('06-15', '06-12')], ['| 4 | 2026-06-15 |', '| 4 | 2026-06-12 |']);
    expect(result.errors).toEqual([]);
    expect([1, 3].map((at) => result.story!.steps[at]!.sources.map((link) => link.url))).toEqual([
      [expect.stringContaining('bde8d216748790')],
      [expect.stringContaining('c8e589f587fe')],
    ]);
  });
});

describe('words that are published as text alone', () => {
  const note: [string, string] = ['## Lessons', '[^1]: disputed\n\n## Lessons'];
  const first = '| 1 | 2026-06-12 | [MITRE](../databases/mitre-cve.md) | Present |';

  it.each([
    '~~Present~~',
    '~~Present~~: x',
    'Present[^1]',
    '[Present](https://e.x)',
    '<del>Present</del>',
  ])('never claims the state of a cell written %s', async (cell) => {
    const result = await edited([first, first.replace('| Present |', `| ${cell} |`)], note);
    expect(result.errors.map((problem) => problem.code)).toContain('unknown-record-state');
    expect(result.story!.steps[0]!.record[0]).toEqual({ field: 'title', state: 'undocumented', value: [], changed: false });
  });

  it('keeps the words of a wrong state apart in the message', async () => {
    const result = await edited([first, first.replace('| Present |', '| Present `a:b` |')]);
    expect(result.errors.map((problem) => problem.message)).toEqual([expect.stringContaining('"Present a:b"')]);
  });

  it.each<[string, [string, string], string]>([
    ['a struck part of the headline', ['affects one artifact.', 'affects ~~one artifact~~ two.'], '**CVE-2026-50628 affects'],
    ['a struck fact name', ['| **CVSS** |', '| ~~**CVSS**~~ |'], '~~**CVSS**~~'],
    ['a struck step heading', ['### Step 3: GitHub', '### Step 3: ~~GitHub~~'], '### Step 3'],
    ['a linked step heading', ['### Step 3: GitHub', '### Step 3: [GitHub](https://e.x)'], '### Step 3'],
    ['a struck part heading', ['### Opposite mistakes', '### ~~Opposite mistakes~~'], '### ~~Opposite'],
    ['a struck column', ['| CPE | CVSS |', '| ~~CPE~~ | CVSS |'], '| ~~CPE~~ |'],
    ['a struck step number', ['| 3 | 2026-06-12 |', '| ~~3~~ | 2026-06-12 |'], '| ~~3~~ |'],
    ['a struck date', ['| 4 | 2026-06-15 |', '| 4 | ~~2026-06-15~~ |'], '| 4 | ~~'],
    ['a struck database', ['| 6 | 2026-08 | [GitHub](../databases/github-advisories.md) |', '| 6 | 2026-08 | ~~[GitHub](../databases/github-advisories.md)~~ |'], '| 6 | 2026-08 |'],
    ['a struck mistake', ['| Misses |', '| ~~Misses~~ |'], '~~Misses~~'],
    ['a struck figure', ['misses a 9.8. | 9.8 |', 'misses a 9.8. | ~~9.8~~ |'], '| ~~9.8~~ |'],
    ['struck HTML in a fact', ['| 12 June 2026 |', '| <del>12</del> June 2026 |'], '<del>12</del>'],
    ['HTML in a step', ['No human review follows.', 'No human review follows <s>soon</s>.'], '<s>soon</s>'],
    ['a block of HTML', ['### Opposite mistakes', '<p>Trailing caveat.</p>\n\n### Opposite mistakes'], '<p>Trailing'],
    ['text after a comment', ['### Opposite mistakes', '<!-- c --> Trailing caveat.\n\n### Opposite mistakes'], '<!-- c -->'],
  ])('reports %s with its line', async (_name, swap, at) => {
    const result = await edited(swap);
    const found = result.errors.find((problem) => problem.code === 'story-format' && /plain text|HTML/.test(problem.message));
    expect(found, result.errors.map((problem) => problem.message).join('\n')).toBeDefined();
    expect(found!.ref).toMatchObject({ file: STUDY, startLine: result.line(at) });
  });

  it.each<[string, [string, string]]>([
    ['the date of "State per database"', ['(as of August 2026)', '(as of ~~August~~ September 2026)']],
    ['a database of "State per database"', ['| [GitLab Advisory Database](../databases/gitlab-advisory-database.md) | No record', '| ~~[GitLab Advisory Database](../databases/gitlab-advisory-database.md)~~ | No record']],
  ])('reports a strike in %s, which the home page shows too', async (_name, swap) => {
    const result = await edited(swap);
    expect(result.errors.map((problem) => [problem.code, problem.message])).toEqual([
      ['story-format', expect.stringContaining('plain text')],
    ]);
  });

  it.each(['The story', 'State per database (as of December 2026)'])(
    'reports a second "%s" section, of which only the first would be shown',
    async (heading) => {
      const result = await edited(['## Lessons', `## ${heading}\n\nMore.\n\n## Lessons`]);
      expect(result.errors.map((problem) => [problem.code, problem.ref.startLine])).toEqual([
        ['duplicate-section', expect.any(Number)],
      ]);
    },
  );

  it('keeps comments silent, and markup that is shown as written', async () => {
    const result = await edited(
      [first, first.replace('| Present |', '| <!-- c --> *Present* |')],
      ['A scanner keyed on NVD over-reports.', 'A scanner keyed on ~~OSV~~ NVD over-reports. <!-- checked -->'],
      ['affects one artifact.', 'affects `one` artifact.'],
    );
    expect(result.errors).toEqual([]);
    expect(result.story!.steps[0]!.record[0]!.state).toBe('present');
  });
});

describe('a study without a story', () => {
  const section = () => {
    const source = fixture().caseStudies[0]!.text;
    return source.slice(source.indexOf('## The story'), source.indexOf('## Lessons'));
  };

  it('a section in prose only means no story and no problem', async () => {
    const result = await edited([section(), '## The story\n\nNot told step by step.\n\n']);
    expect(result.story).toBeUndefined();
    expect(result.errors).toEqual([]);
  });

  it('a missing section is an error', async () => {
    const result = await edited([section(), '']);
    expect(result.errors.map((problem) => [problem.code, problem.message])).toEqual([
      ['missing-section', 'The "The story" section is missing.'],
    ]);
  });
});

describe('faults in a story', () => {
  const headline = '**CVE-2026-50628 affects one artifact.';

  it('an unknown state word is an error and reads Not documented', async () => {
    const result = await edited(['| 1 | 2026-06-12 | [MITRE](../databases/mitre-cve.md) | Present |', '| 1 | 2026-06-12 | [MITRE](../databases/mitre-cve.md) | **Broken**: x |']);
    expect(result.errors).toEqual([
      expect.objectContaining({
        code: 'unknown-record-state',
        message: '"Broken" is not a record state; use Present, Empty, Wrong, Sidelined or Not documented.',
        ref: expect.objectContaining({ file: STUDY, startLine: result.line('**Broken**') }),
      }),
    ]);
    expect(result.story!.steps[0]!.record[0]).toMatchObject({ state: 'undocumented', value: [], changed: false });
  });

  it.each<[string, [string, string], string, string, string]>([
    ['no headline', [headline, 'CVE-2026-50628 affects one artifact.'], 'story-format', 'headline', '## The story'],
    ['no lead', ['This is what happened to one real record between June and August 2026.\n', ''], 'story-format', 'lead', '## The story'],
    ['no facts', ['| **Affected** | `org.apache.cxf:cxf-rt-rs-security-oauth2` |\n| **CVSS** | 9.8 |\n| **Published** | 12 June 2026 |\n', ''], 'story-format', 'one to four facts', '| | |'],
    ['a gap in the numbering', ['### Step 3:', '### Step 7:'], 'story-format', 'Step 3 is missing', '### Step 7:'],
    ['an unknown heading', ['### Opposite mistakes', '### Aside\n\ntext\n\n### Opposite mistakes'], 'story-format', '"Aside"', '### Aside'],
    ['an unknown column', ['| Title | Package coordinates |', '| Name | Package coordinates |'], 'story-format', '"Name"', '| Name |'],
    ['a repeated column', ['| Title | Package coordinates |', '| Title | Title |'], 'story-format', 'twice', '| Title | Title |'],
    ['a date the Timeline lacks', ['| 4 | 2026-06-15 |', '| 4 | 2026-06-16 |'], 'story-step-not-in-timeline', 'No Timeline row has the date 2026-06-16 at NVD.', '| 4 | 2026-06-16 |'],
    ['a bold Not documented', ['| Not documented | Empty | **Wrong**', '| **Not documented** | Empty | **Wrong**'], 'story-format', 'cannot be a change', '| **Not documented**'],
    ['a one-sided pair of mistakes', ['| Misses | A scanner keyed on GitLab misses a 9.8. | 9.8 |\n', ''], 'story-format', 'Misses', '| Mistake |'],
    ['a long "Misses" figure', ['misses a 9.8. | 9.8 |', 'misses a 9.8. | 9.8 critical |'], 'story-format', '8 characters', '9.8 critical'],
    ['text beside the state table', ['### Opposite mistakes', 'A note.\n\n### Opposite mistakes'], 'story-format', 'only its table', 'A note.'],
  ])('reports %s with its line', async (_name, swap, code, part, at) => {
    const result = await edited(swap);
    const found = result.errors.find((problem) => problem.code === code && problem.message.includes(part));
    expect(found, result.errors.map((problem) => problem.message).join('\n')).toBeDefined();
    expect(found!.ref.file).toBe(STUDY);
    expect(found!.ref.startLine).toBe(result.line(at));
  });

  it('reports a step without a body, and a table with a row too few', async () => {
    const source = fixture().caseStudies[0]!.text;
    const body = source.slice(source.indexOf('GitHub creates GHSA'), source.indexOf('### Step 4:'));
    const empty = await edited([body, '']);
    expect(empty.errors.map((problem) => problem.message)).toEqual(['Step 3 has no text.']);
    const row = source.split('\n').find((line) => line.startsWith('| 6 |'))!;
    const short = await edited([`${row}\n`, '']);
    expect(short.errors.map((problem) => problem.message)).toEqual(['The state table needs one row per step: 6, not 5.']);
  });

  it('reports every fault at once', async () => {
    const result = await edited([headline, 'x'], ['| 4 | 2026-06-15 |', '| 4 | 2026-06-16 |'], ['misses a 9.8. | 9.8 |', 'misses a 9.8. | 9.8 critical |']);
    expect(result.errors.map((problem) => problem.code).sort()).toEqual(['story-format', 'story-format', 'story-step-not-in-timeline']);
  });
});

describe('a page filled in from TEMPLATE.md', () => {
  it('gives a valid story', async () => {
    let page = readFileSync(path.join(FIXTURE, 'case-studies', 'TEMPLATE.md'), 'utf8');
    const fill = (placeholder: string, value: string) => {
      expect(page).toContain(placeholder);
      page = page.replace(placeholder, value);
    };
    fill('<headline: what a reader should remember>', 'One record, two views.');
    fill('<One or two sentences, with the period covered.>', 'In May 2026.');
    fill('| **<fact>** | <value> |', '| **CVSS** | 5.0 |');
    fill('### Step 1: <heading>', '### Step 1: It is published');
    fill('<What happened, in about 60 words.>', 'The record is published.');
    fill('### Step 2: <heading>', '### Step 2: It moves on');
    fill('<What happened, in about 60 words.>', 'The record is copied.');
    fill('| 1 | <date> | <db> | <state> | <state> | <state> | <state> | <state> |', '| 1 | 2026-05-01 | MITRE CVE List | Present | Present | Not documented | Not documented | Not documented |');
    fill('| 2 | <date> | <db> | <state> | <state> | <state> | <state> | <state> |', '| 2 | 2026-05-02 | NVD | **Empty** | Not documented | Not documented | Not documented | Not documented |');
    fill('| Over-reports | <sentence> | <figure> |', '| Over-reports | One scanner flags too much. | many |');
    fill('| Misses | <sentence> | <figure, at most 8 characters> |', '| Misses | One scanner flags nothing. | 5.0 |');
    fill('| <date> | <db> | <what happened, with a permalink to the record state> |', '| 2026-05-01 | MITRE CVE List | published |\n| 2026-05-02 | NVD | copied |');
    fill('A["<db>: <state>"] -- "<hop>" --> B["<db>: <state>"]', 'A["MITRE CVE List: OK"] -- "conversion" --> B["NVD: DEGRADED"]');
    page = page.replace('(../databases/<page>.md)', '(../databases/nvd.md)').replace('[<db>]', '[NVD]');

    const corpus = patch(fixture(), 'case-studies/README.md', '](cve-2026-50628-cxf.md)', '](cve-2026-50628-cxf.md) [two](cve-2.md)');
    corpus.caseStudies.push(parseDoc('case-studies/cve-2.md', page));
    const result = await buildMesh(corpus);
    expect(result.problems.filter((problem) => problem.severity === 'error' && problem.ref.file === 'case-studies/cve-2.md')).toEqual([]);
    const filled = result.mesh.caseStudies.find((study) => study.slug === 'cve-2')!.story!;
    expect(filled.steps.map((step) => [step.node, step.turn])).toEqual([
      ['mitre-cve', 'start'],
      ['nvd', 'arrival'],
    ]);
    expect(filled.mistakes?.misses.figure).toBe('5.0');
  });
});

describe('dates and headings', () => {
  it.each([
    ['2026-06-12', '12 June 2026'],
    ['2026-08', 'August 2026'],
    ['later', 'later'],
    ['2026-13-01', '2026-13-01'],
  ])('shows %s as %s', (from, to) => {
    expect(displayDate(from)).toBe(to);
  });

  it.each([
    ['August 2026', 'Where the record stood in August 2026'],
    ['2026-08', 'Where the record stood in August 2026'],
    ['12 August 2026', 'Where the record stood as of 12 August 2026'],
    [undefined, 'Where the record stood'],
  ])('heads the states of %s', (asOf, heading) => {
    expect(stoodHeading(asOf)).toBe(heading);
  });
});

describe('the contribution steps', () => {
  it('are the first ordered list under "Adding a database page"', () => {
    const list = contributionSteps(fixture().contributing)!;
    expect(list.ordered).toBe(true);
    expect(list.children).toHaveLength(4);
    expect(textOf(list.children[0])).toContain('databases/TEMPLATE.md');
  });

  it('are reported when missing', async () => {
    const corpus = patch(fixture(), 'CONTRIBUTING.md', '## Adding a database page', '## Adding pages');
    expect(contributionSteps(corpus.contributing)).toBeUndefined();
    const result = await buildMesh(corpus);
    expect(result.problems.filter((problem) => problem.severity === 'error')).toEqual([
      expect.objectContaining({ code: 'missing-section', ref: expect.objectContaining({ file: 'CONTRIBUTING.md' }) }),
    ]);
  });
});
