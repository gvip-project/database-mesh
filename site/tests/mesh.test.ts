import { beforeAll, describe, expect, it } from 'vitest';
import { parseDoc, type Corpus } from '../src/lib/corpus.ts';
import { FIELDS } from '../src/lib/effects.ts';
import { buildMesh, hopPlaces } from '../src/lib/mesh.ts';
import type { Hop, Mesh, Problem } from '../src/lib/model.ts';
import { fixture, patch } from './helpers.ts';

let mesh: Mesh;
let problems: Problem[];
beforeAll(async () => {
  ({ mesh, problems } = await buildMesh(fixture()));
});

/** Documented fields only, as "primary" or "primary + also, also". */
function table(hops: Hop[]) {
  return Object.fromEntries(
    hops.map((hop) => [
      hop.slug,
      Object.fromEntries(
        FIELDS.flatMap(({ id }) => {
          const { primary, also } = hop.fields[id];
          return primary ? [[id, also.length ? `${primary} + ${also.join(', ')}` : primary]] : [];
        }),
      ),
    ]),
  );
}

const exploitation = { exploitation: 'kept' };
const packaged = { package: 'kept' };
const EXPECTED = {
  'mitre-cve--nvd': { title: 'dropped', package: 'dropped + kept', cpe: 'dropped + altered, added', review: 'mentioned' },
  'nvd--mitre-cve': { cpe: 'added' },
  'cisa-adp--mitre-cve': { cvss: 'added', exploitation: 'added' },
  'nvd--github-advisories': { title: 'absent', package: 'absent', review: 'absent' },
  'github-advisories--osv': { review: 'kept' },
  'mitre-cve--osv': { package: 'absent', ranges: 'altered + kept', cpe: 'kept' },
  'nvd--gitlab-advisory-database': { cpe: 'kept', package: 'added' },
  'github-advisories--gitlab-advisory-database': { review: 'filtered' },
  'nvd--euvd': { cpe: 'kept', cvss: 'kept' },
  'cisa-kev--euvd': exploitation,
  'cisa-kev--mitre-cve': exploitation,
  'cisa-kev--vulnerablecode': exploitation,
  'mitre-cve--cisa-kev': { exploitation: 'filtered' },
  'github-advisories--vulnerablecode': packaged,
  'osv--vulnerablecode': packaged,
  'gitlab-advisory-database--vulnerablecode': packaged,
  'cnas--mitre-cve': {},
  'github-advisories--mitre-cve': {},
  'ecosystem-databases--osv': {},
  'mitre-cve--euvd': {},
  'nvd--vulnerablecode': {},
  'nvd--cisa-kev': {},
  'mitre-cve--vulnerablecode': {},
};

const codes = (list: Problem[], severity: Problem['severity']) =>
  list.filter((problem) => problem.severity === severity).map((problem) => problem.code);
const find = (list: Problem[], code: string) => list.filter((problem) => problem.code === code);
const build = async (corpus: Corpus) => (await buildMesh(corpus)).problems;

describe('buildMesh on today’s Markdown', () => {
  it('matches the expected field table', () => {
    expect(table(mesh.hops)).toEqual(EXPECTED);
  });

  it('finds 11 nodes, 23 hops and 2 indirect flows', () => {
    expect(mesh.nodes).toHaveLength(11);
    expect(mesh.nodes.filter((node) => node.page)).toHaveLength(8);
    expect(mesh.hops).toHaveLength(23);
    expect(mesh.hops.filter((hop) => hop.inMaster)).toHaveLength(19);
    expect(mesh.hops.filter((hop) => hop.dashed).map((hop) => hop.slug)).toEqual(['mitre-cve--osv']);
    expect(mesh.indirect.map((flow) => `${flow.from}>${flow.to}`).sort()).toEqual([
      'mitre-cve>github-advisories',
      'nvd>osv',
    ]);
    expect(mesh.nodes.find((node) => node.key === 'cisa-adp')).toMatchObject({
      name: 'CISA ADP',
      detail: 'Vulnrichment',
      group: 'enrichment',
    });
  });

  it('takes both counterparts named before a bullet’s colon', () => {
    for (const slug of ['mitre-cve--cisa-kev', 'nvd--cisa-kev']) {
      const hop = mesh.hops.find((candidate) => candidate.slug === slug);
      expect(hop?.evidence.map((item) => item.kind)).toContain('ingests');
    }
  });

  it('reads the database pages', () => {
    const nvd = mesh.databases.find((page) => page.slug === 'nvd');
    expect(nvd?.title).toBe('NVD (National Vulnerability Database)');
    expect(nvd?.glance.map(([key]) => key)).toContain('Data license');
    expect(nvd?.index).toMatchObject({ Operator: 'NIST', Format: 'NVD API 2.0 JSON, CPE 2.3' });
    expect(nvd?.sections.map((section) => section.heading)).toContain('Enrichment performed');
    expect(nvd?.localDiagram.nodes.find((node) => node.id === 'GHSA')?.node).toBe('github-advisories');
    expect(mesh.databases.map((page) => page.slug).slice(0, 3)).toEqual(['mitre-cve', 'nvd', 'github-advisories']);
  });

  it('reads the case study and marks the hops it shows', () => {
    const [study] = mesh.caseStudies;
    expect(study?.title).toContain('CVE-2026-50628');
    expect(study?.states.heading).toBe('State per database (as of August 2026)');
    expect(study?.states.rows.map((row) => row.node)).toEqual([
      'mitre-cve',
      'nvd',
      'github-advisories',
      'gitlab-advisory-database',
      'osv',
    ]);
    expect(study?.states.asOf).toBe('August 2026');
    expect(study?.states.rows.map((row) => row.status)).toEqual(['OK', 'DEGRADED', 'DEGRADED', 'MISSING', 'DILUTED']);
    expect(study?.timeline[2]).toMatchObject({ date: '2026-06-12', node: 'github-advisories' });
    expect(study?.journey.nodes.find((node) => node.id === 'MITRE2')?.node).toBe('mitre-cve');
    expect(mesh.hops.filter((hop) => hop.caseStudies.length).map((hop) => hop.slug).sort()).toEqual([
      'cnas--mitre-cve',
      'github-advisories--gitlab-advisory-database',
      'github-advisories--osv',
      'mitre-cve--nvd',
      'mitre-cve--osv',
      'nvd--github-advisories',
      'nvd--mitre-cve',
    ]);
  });

  it('every quote is found at its source reference', () => {
    const corpus = fixture();
    const docs = new Map([corpus.readme, ...corpus.databases].map((doc) => [doc.file, doc.text.split('\n')]));
    const flatten = (text: string) =>
      text
        .replace(/<br\s*\/?>/g, ' ')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[*`]/g, '')
        .replace(/\s+/g, ' ');
    const statements = mesh.hops.flatMap((hop) => FIELDS.flatMap(({ id }) => hop.fields[id].statements));
    expect(statements.length).toBeGreaterThan(50);
    for (const { quote, evidence } of statements) {
      const { file, startLine, endLine } = evidence.ref;
      const lines = docs.get(file)?.slice(startLine - 1, endLine).join('\n') ?? '';
      expect(flatten(lines), `${file}:${startLine} ${quote}`).toContain(quote);
    }
  });

  it('points an edge’s evidence at the edge’s own line', () => {
    const hop = mesh.hops.find((candidate) => candidate.slug === 'osv--vulnerablecode');
    const master = hop?.evidence.find((item) => item.kind === 'master');
    const line = fixture().readme.text.split('\n')[(master?.ref.startLine ?? 0) - 1];
    expect(line).toContain('OSV -- "importer" --> VC');
    expect(master?.ref.endLine).toBe(master?.ref.startLine);
  });

  it('the fixture has warnings but no errors', () => {
    expect(codes(problems, 'error')).toEqual([]);
    expect(codes(problems, 'warning').length).toBeGreaterThan(0);
  });

  it('reports the four flows missing from the master graph as drift', () => {
    const missing = find(problems, 'flow-drift').filter((problem) => problem.message.includes('README.md master graph'));
    expect(missing.map((problem) => problem.message.split(' is described')[0]).sort()).toEqual([
      'CISA KEV → MITRE CVE List',
      'CISA KEV → VulnerableCode',
      'MITRE CVE List → VulnerableCode',
      'NVD → CISA KEV',
    ]);
    expect(missing).toContainEqual(
      expect.objectContaining({
        ref: expect.objectContaining({ file: 'databases/cisa-kev.md', startLine: 40 }),
        message:
          'CISA KEV → MITRE CVE List is described here but missing from: README.md master graph, databases/mitre-cve.md "Ingests from", databases/mitre-cve.md "Local mesh".',
      }),
    );
  });

  it('does not ask a flow bullet to link a box that has no page', () => {
    const drift = find(problems, 'flow-drift').map((problem) => problem.message);
    expect(drift.filter((message) => /^(CNAs|CISA ADP|Ecosystem databases) →/.test(message))).toEqual([]);
  });

  it('lists every place a hop should be described', () => {
    const hop = mesh.hops.find((candidate) => candidate.slug === 'cnas--mitre-cve') as Hop;
    expect(hopPlaces(mesh, hop).map((place) => [place.label, place.documented])).toEqual([
      ['README.md master graph', true],
      ['databases/mitre-cve.md "Local mesh"', true],
    ]);
  });

  it('removing the case study leaves field effects unchanged', async () => {
    const without = await buildMesh({ ...fixture(), caseStudies: [] });
    expect(table(without.mesh.hops)).toEqual(table(mesh.hops));
    expect(without.mesh.hops.every((hop) => hop.caseStudies.length === 0)).toBe(true);
  });
});

describe('adding to the Markdown', () => {
  it('a new database in Markdown becomes a node with hops', async () => {
    let corpus = fixture();
    corpus = patch(
      corpus,
      'README.md',
      '    NVD -- "importer" --> VC\n',
      '    NVD -- "importer" --> VC\n    RHDB["Red Hat Security Data"]\n    NVD -- "CPEs dropped" --> RHDB\n',
    );
    const row = '[databases/redhat.md](databases/redhat.md) |';
    corpus = patch(corpus, 'README.md', '| VulnerableCode           |', `| Red Hat Security Data | Red Hat | ${row}\n| VulnerableCode           |`);
    corpus = patch(
      corpus,
      'databases/README.md',
      '| VulnerableCode |',
      '| Red Hat Security Data | Red Hat | RHSA | CSAF | Vendor data | [redhat.md](redhat.md) |\n| VulnerableCode |',
    );
    corpus.databases.push(
      parseDoc(
        'databases/redhat.md',
        [
          '# Red Hat Security Data',
          'Vendor data.',
          '## At a glance',
          '| | |\n|---|---|\n| **Operator** | Red Hat |',
          '## Scope',
          'Red Hat products.',
          '## Ingests from',
          '- [NVD](nvd.md): CVSS scores.',
          '## Feeds into',
          'Nothing.',
          '## Local mesh',
          '```mermaid\nflowchart LR\n    NVD["NVD"] -- "CPEs dropped" --> RH["Red Hat Security Data"]\n```',
          '## Enrichment performed',
          'None.',
          '## Known data-quality issues',
          'None.',
        ].join('\n\n'),
      ),
    );
    const result = await buildMesh(corpus);
    expect(codes(result.problems, 'error')).toEqual([]);
    expect(result.mesh.nodes.find((node) => node.key === 'redhat')).toMatchObject({
      name: 'Red Hat Security Data',
      page: 'redhat',
    });
    const hop = result.mesh.hops.find((candidate) => candidate.slug === 'nvd--redhat');
    expect(hop?.fields.cpe.primary).toBe('dropped');
    expect(hop?.fields.cvss.primary).toBe('kept');
  });
});

describe('problems', () => {
  const nvd = 'databases/nvd.md';

  it('missing-section', async () => {
    const list = await build(patch(fixture(), nvd, '## Scope', '## Coverage'));
    expect(find(list, 'missing-section')).toEqual([
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('"Scope"') }),
    ]);
  });

  it('missing-diagram', async () => {
    const list = await build(patch(fixture(), nvd, '```mermaid', '```text'));
    expect(codes(list, 'error')).toEqual(['missing-diagram']);
  });

  it('diagram-syntax, at the Markdown line', async () => {
    const corpus = patch(fixture(), nvd, 'RH["Red Hat and other', 'RH["Red Hat and other"]]] ((');
    const [problem] = find(await build(corpus), 'diagram-syntax');
    const line = corpus.databases.find((doc) => doc.file === nvd)?.text.split('\n')[(problem?.ref.startLine ?? 0) - 1];
    expect(problem?.severity).toBe('error');
    expect(line).toContain('RH["Red Hat');
  });

  it('a broken master graph is reported, not thrown', async () => {
    const list = await build(patch(fixture(), 'README.md', '```mermaid', '```text'));
    expect(codes(list, 'error')).toContain('missing-diagram');
  });

  it('page-not-listed', async () => {
    let corpus = patch(fixture(), 'databases/README.md', '[nvd.md](nvd.md)', 'none');
    corpus = patch(corpus, 'case-studies/README.md', '](cve-2026-50628-cxf.md)', '](TEMPLATE.md)');
    const list = find(await build(corpus), 'page-not-listed');
    expect(list.map((problem) => problem.ref.file)).toEqual(['case-studies/cve-2026-50628-cxf.md', nvd]);
  });

  it('page-not-in-master-graph', async () => {
    const list = await build(patch(fixture(), 'README.md', 'NVD["NVD"]', 'NVD["The US database"]'));
    expect(find(list, 'page-not-in-master-graph')).toEqual([expect.objectContaining({ severity: 'error' })]);
  });

  it('broken-link', async () => {
    const list = await build(patch(fixture(), nvd, '(mitre-cve.md):', '(mitre.md):'));
    expect(find(list, 'broken-link')).toEqual([
      expect.objectContaining({ severity: 'error', message: expect.stringContaining('mitre.md') }),
    ]);
  });

  it('duplicate-name', async () => {
    const list = await build(patch(fixture(), 'databases/README.md', '| OSV.dev |', '| NVD |'));
    expect(codes(list, 'error')).toContain('duplicate-name');
  });

  it('duplicate-key', async () => {
    const list = await build(
      patch(fixture(), 'README.md', '    CNA -- "CVE JSON 5.x records"', '    X["Mitre CVE"]\n    CNA -- "CVE JSON 5.x records"'),
    );
    expect(codes(list, 'error')).toEqual(['duplicate-key']);
  });

  it('ambiguous-alias', async () => {
    const list = await build(patch(fixture(), nvd, '[GitHub Advisories](github-advisories.md):', '[GitHub](gitlab-advisory-database.md):'));
    expect(find(list, 'ambiguous-alias')).toEqual([expect.objectContaining({ severity: 'warning' })]);
  });

  it('line-style-drift', async () => {
    const list = await build(patch(fixture(), 'databases/osv.md', '-. "CVE conversion:<br/>Git ranges only,<br/>no package coordinates" .->', '-- "CVE conversion:<br/>Git ranges only,<br/>no package coordinates" -->'));
    expect(find(list, 'line-style-drift')).toEqual([expect.objectContaining({ severity: 'warning' })]);
  });

  it('case-study-not-linked', async () => {
    const list = await build(
      patch(fixture(), 'databases/gitlab-advisory-database.md', '(../case-studies/cve-2026-50628-cxf.md)', '(../README.md)'),
    );
    expect(find(list, 'case-study-not-linked')).toEqual([
      expect.objectContaining({ severity: 'warning', ref: expect.objectContaining({ file: 'databases/gitlab-advisory-database.md' }) }),
    ]);
  });

  it('reports every error at once', async () => {
    let corpus = patch(fixture(), nvd, '## Scope', '## Coverage');
    corpus = patch(corpus, 'databases/osv.md', '(mitre-cve.md):', '(mitre.md):');
    corpus = patch(corpus, 'databases/euvd.md', '```mermaid', '```text');
    expect(codes(await build(corpus), 'error').sort()).toEqual(['broken-link', 'missing-diagram', 'missing-section']);
  });
});

describe('wording that is not this flow', () => {
  const nvd = 'databases/nvd.md';
  const euvd = '- [ENISA EUVD](euvd.md): CPEs and aggregated scores are mirrored.\n';
  const hop = (result: Awaited<ReturnType<typeof buildMesh>>, slug: string) =>
    result.mesh.hops.find((candidate) => candidate.slug === slug);
  const effects = (found: Hop | undefined) => table(found ? [found] : [])[found?.slug ?? ''];
  const master = (lines: string) =>
    patch(fixture(), 'README.md', '    NVD -- "importer" --> VC\n', `    NVD -- "importer" --> VC\n${lines}`);

  it('keeps sub-bullets apart, and quotes each', async () => {
    const result = await buildMesh(
      patch(fixture(), nvd, euvd, '- [ENISA EUVD](euvd.md): records\n  - CPEs\n  - title dropped\n  - package coordinates added\n'),
    );
    const found = hop(result, 'nvd--euvd');
    expect(effects(found)).toMatchObject({ title: 'dropped', package: 'added', cpe: 'kept' });
    expect(found?.fields.title.statements.map((statement) => statement.quote)).toContain('title dropped');
  });

  it('ignores HTML comments and reads a line break as a space', async () => {
    let corpus = patch(fixture(), nvd, euvd, '- [ENISA EUVD](euvd.md): exploitation<br>status <!-- TODO title dropped? -->\\\nis mirrored.\n');
    corpus = patch(corpus, nvd, '# NVD (National Vulnerability Database)', '# NVD (National Vulnerability Database) <!-- TODO rename -->');
    const result = await buildMesh(corpus);
    expect(hop(result, 'nvd--euvd')?.fields.title.primary).toBeNull();
    expect(hop(result, 'nvd--euvd')?.fields.exploitation.primary).toBe('kept');
    expect(result.mesh.databases.find((page) => page.slug === 'nvd')?.title).toBe('NVD (National Vulnerability Database)');
  });

  it('counts a counterpart only when it opens the bullet', async () => {
    const before = await buildMesh(fixture());
    const result = await buildMesh(
      patch(fixture(), 'databases/euvd.md', '- Vendor advisories,', '- No direct flow to [OSV.dev](osv.md): nothing is sent.\n- Vendor advisories,'),
    );
    expect(result.mesh.hops.map((found) => found.slug).sort()).toEqual(before.mesh.hops.map((found) => found.slug).sort());
  });

  it('draws no flow for a line without an arrow head', async () => {
    const result = await buildMesh(master('    EUVD ~~~ OSV\n    OSV --- EUVD\n'));
    expect(result.mesh.hops).toHaveLength(23);
    expect(codes(result.problems, 'error')).toEqual([]);
  });

  it('does not take a labelled box for the master box with the same id', async () => {
    const edge = 'flowchart LR\n    EUVD -- "title dropped" --> VC["VulnCheck KEV"]\n';
    const result = await buildMesh(patch(fixture(), 'databases/euvd.md', 'flowchart LR\n', edge));
    expect(hop(result, 'euvd--vulnerablecode')).toBeUndefined();
    expect(hop(result, 'euvd--cisa-kev')).toBeUndefined();
  });

  it('reports odd ids and unreadable links without giving up on the rest', async () => {
    let corpus = patch(fixture(), nvd, 'flowchart LR\n', 'flowchart LR\n    C++["C++ scanners"] --> NVD\n');
    corpus = patch(corpus, nvd, '## Scope', '## Coverage');
    corpus = patch(corpus, 'databases/osv.md', '(mitre-cve.md):', '(foo%zz.md):');
    const list = await build(corpus);
    expect(codes(list, 'error').sort()).toEqual(['broken-link', 'missing-section']);
    expect(find(list, 'broken-link')[0]?.ref).toMatchObject({ file: 'databases/osv.md' });
  });

  it('reports an edge that ends at a subgraph, at its line', async () => {
    const corpus = master('    NVD --> aggregators\n');
    const title = /subgraph (\w+)\["Aggregators"\]/.exec(corpus.readme.text)?.[1];
    const result = await buildMesh(patch(corpus, 'README.md', 'NVD --> aggregators', `NVD --> ${title}`));
    const [problem] = find(result.problems, 'edge-to-subgraph');
    expect(problem?.severity).toBe('error');
    expect(corpus.readme.text.split('\n')[(problem?.ref.startLine ?? 0) - 1]).toContain('NVD --> aggregators');
  });

  it('reports the pages of a master graph without boxes', async () => {
    const corpus = fixture();
    const block = corpus.readme.tree.children.find((node) => node.type === 'code' && node.lang === 'mermaid');
    if (block?.type !== 'code') throw new Error('no master graph');
    const list = await build(patch(corpus, 'README.md', block.value, 'flowchart LR'));
    expect(find(list, 'page-not-in-master-graph')).toHaveLength(8);
  });

  it('reports a fragment that no heading has', async () => {
    let corpus = patch(fixture(), nvd, '## Scope', '## Scope\n\nSee [a](#nowhere), [b](osv.md#scope) and [c](osv.md#nothing).');
    corpus = patch(corpus, 'databases/osv.md', '## Scope', '## Scope\n\nSee [d](../README.md#why-this-matters).');
    const list = find(await build(corpus), 'broken-link');
    expect(list.map((problem) => /"(.*?)"/.exec(problem.message)?.[1]).sort()).toEqual(['#nowhere', 'osv.md#nothing']);
  });
});

describe('a case study written from the template', () => {
  const study = [
    '# CVE-1: a study',
    'Summary.',
    '## The record',
    '| | |\n|---|---|\n| **Affected** | x |',
    '## Timeline',
    '| Date | Database | Event |\n|---|---|---|\n| 2026-01-01 <!-- check --> | NVD | seen |\n| 2026-01-02 | Some vendor | seen |',
    '## State per database',
    '| Database | State | What is wrong |\n|---|---|---|\n| [NVD](../databases/nvd.md) | x | nothing |',
    "## The record's journey",
    '```mermaid\nflowchart LR\n    A["MITRE CVE List: published"] -- "conversion" --> B["NVD: DEGRADED"]\n    B --> C["GitHub: MISSING: no record"]\n    C --- D["NASA: lost"]\n```',
    '## The story',
    'Not told step by step.',
    '## Lessons',
    '- none',
    '## Sources',
    '- none',
  ].join('\n\n');
  const add = (text: string) => {
    const corpus = patch(fixture(), 'case-studies/README.md', '](cve-2026-50628-cxf.md)', '](cve-2026-50628-cxf.md) [two](cve-1.md)');
    corpus.caseStudies.push(parseDoc('case-studies/cve-1.md', text));
    return buildMesh(corpus);
  };

  it('is connected to the mesh', async () => {
    const result = await add(study);
    const found = result.mesh.caseStudies.find((candidate) => candidate.slug === 'cve-1')!;
    expect(found.journey.nodes.map((box) => [box.node, box.status])).toEqual([
      ['mitre-cve', undefined],
      ['nvd', 'DEGRADED'],
      ['github-advisories', 'MISSING'],
      [undefined, 'NASA'],
    ]);
    expect(result.mesh.hops.filter((hop) => hop.caseStudies.includes('cve-1')).map((hop) => hop.slug).sort()).toEqual([
      'mitre-cve--nvd',
      'nvd--github-advisories',
    ]);
    expect(found.timeline.map((event) => [event.date, event.node, event.name])).toEqual([
      ['2026-01-01', 'nvd', 'NVD'],
      ['2026-01-02', undefined, 'Some vendor'],
    ]);
    expect(find(result.problems, 'journey-not-on-map')).toEqual([]);
  });

  it('takes no status from boxes that disagree', async () => {
    const result = await add(study.replace('C --- D["NASA: lost"]', 'C --- D["NVD: OK"]'));
    const found = result.mesh.caseStudies.find((candidate) => candidate.slug === 'cve-1')!;
    expect(found.states.rows).toEqual([expect.not.objectContaining({ status: expect.anything() })]);
    expect(found.states.asOf).toBeUndefined();
  });

  it('comes in the order of the index table', async () => {
    const slugs = async (table: string) => {
      const corpus = patch(fixture(), 'case-studies/README.md', '| [CVE-2026-50628 (Apache CXF)](cve-2026-50628-cxf.md)', `${table}| [CVE-2026-50628 (Apache CXF)](cve-2026-50628-cxf.md)`);
      corpus.caseStudies.push(parseDoc('case-studies/cve-1.md', study));
      return (await buildMesh(corpus)).mesh.caseStudies.map((found) => found.slug);
    };
    expect(await slugs('| [one](cve-1.md) | first |\n')).toEqual(['cve-1', 'cve-2026-50628-cxf']);
  });

  it('is warned about when no edge of its journey is a flow', async () => {
    const result = await add(study.replace(/```mermaid\n[\s\S]*?```/, '```mermaid\nflowchart LR\n    A["x"] --> B["y"]\n```'));
    expect(find(result.problems, 'journey-not-on-map')).toEqual([
      expect.objectContaining({ severity: 'warning', ref: expect.objectContaining({ file: 'case-studies/cve-1.md' }) }),
    ]);
  });
});
