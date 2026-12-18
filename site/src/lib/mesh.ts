import type { ListItem, Paragraph, PhrasingContent, Root, RootContent } from 'mdast';
import { anchor, anchorsOf, linkTarget, resolveLink, safeDecode, textOf, type Corpus, type Doc } from './corpus.ts';
import { extractEffects, FIELDS, foldField, SOURCE_ORDER } from './effects.ts';
import { DiagramError, parseFlowchart } from './mermaid.ts';
import type {
  CaseStudy,
  DatabasePage,
  Diagram,
  Evidence,
  FieldCell,
  FieldId,
  Hop,
  IndirectFlow,
  Mesh,
  MeshNode,
  Problem,
  Section,
  SourceKind,
  SourceRef,
  Status,
} from './model.ts';
import { createResolver, links, pageSlug, refOf, tableRows, type Resolver } from './names.ts';
import { checkStates, contributionSteps, readStory } from './story.ts';

const DATABASE_SECTIONS = [
  'At a glance',
  'Scope',
  'Ingests from',
  'Feeds into',
  'Local mesh',
  'Enrichment performed',
  'Known data-quality issues',
];
const CASE_SECTIONS = ['The record', 'Timeline', 'State per database', "The record's journey", 'The story', 'Lessons', 'Sources'];
const STATUSES = new Set(['OK', 'DEGRADED', 'DILUTED', 'MISSING']);

export type Report = (severity: Problem['severity'], code: string, ref: SourceRef, message: string) => void;

function splitPage(doc: Doc) {
  const summary: RootContent[] = [];
  const sections: Section[] = [];
  let title = '';
  for (const node of doc.tree.children) {
    if (node.type === 'heading' && node.depth === 1 && !title) title = textOf(node);
    else if (node.type === 'heading' && node.depth === 2) {
      const heading = textOf(node);
      sections.push({ heading, anchor: node.data?.anchor ?? anchor(heading), nodes: [], ref: refOf(doc, node) });
    } else {
      const section = sections.at(-1);
      if (!section) summary.push(node);
      else {
        section.nodes.push(node);
        section.ref.endLine = node.position?.end.line ?? section.ref.endLine;
      }
    }
  }
  return { title: title || pageSlug(doc.file), summary, sections };
}

/** A section by heading prefix, so that "State per database (as of …)" is found. */
const sectionOf = (sections: Section[], name: string) => sections.find((section) => section.heading.startsWith(name));
const asRoot = (nodes: RootContent[]): Root => ({ type: 'root', children: nodes });
const emptyDiagram = (ref: SourceRef): Diagram => ({ groups: [], nodes: [], edges: [], ref });

/** Parses the first Mermaid block among `nodes`, reporting a missing or broken one. */
async function readDiagram(doc: Doc, nodes: RootContent[], ref: SourceRef, report: Report): Promise<Diagram> {
  const block = nodes.find((node) => node.type === 'code' && node.lang === 'mermaid');
  if (block?.type !== 'code') {
    report('error', 'missing-diagram', ref, 'There is no Mermaid diagram here.');
    return emptyDiagram(ref);
  }
  const blockRef = refOf(doc, block);
  try {
    const diagram = await parseFlowchart(block.value, blockRef);
    // An edge to a subgraph has no box to start or end at, so it can be neither a flow nor drawn.
    const boxes = new Set(diagram.nodes.map((box) => box.id));
    const refs = edgeRefs(doc, diagram);
    diagram.edges = diagram.edges.filter((edge, index) => {
      if (boxes.has(edge.from) && boxes.has(edge.to)) return true;
      const message = `The edge from ${edge.from} to ${edge.to} ends at a subgraph; draw it between two boxes.`;
      report('error', 'edge-to-subgraph', refs[index]!, message);
      return false;
    });
    return diagram;
  } catch (error) {
    const line = error instanceof DiagramError ? error.line : blockRef.startLine;
    const message = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ');
    report('error', 'diagram-syntax', { file: doc.file, startLine: line, endLine: line }, message);
    return emptyDiagram(blockRef);
  }
}

function resolveBoxes(diagram: Diagram, resolver: Resolver): void {
  for (const box of diagram.nodes) {
    const key = resolver.resolve(box);
    if (key) box.node = key;
    // In "NVD: …" the capitals are a database's name, not a status.
    if (box.status && !STATUSES.has(box.status) && resolver.resolve({ lines: [box.status] })) delete box.status;
  }
}

interface Flow {
  from: string;
  to: string;
  evidence: Evidence;
}

/** The source line of each edge; the whole block where it cannot be told. */
function edgeRefs(doc: Doc, diagram: Diagram): SourceRef[] {
  const { startLine, endLine } = diagram.ref;
  const lines = doc.text
    .split('\n')
    .slice(startLine, endLine - 1)
    .map((line) => line.replace(/<br\s*\/?>/g, ' ').replace(/\s+/g, ' '));
  const used = new Set<number>();
  return diagram.edges.map((edge) => {
    const mentions = (line: string, id: string) =>
      new RegExp(`(?<![\\w])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`).test(line);
    const index = lines.findIndex(
      (line, at) => !used.has(at) && line.includes(edge.label) && mentions(line, edge.from) && mentions(line, edge.to),
    );
    if (index < 0) return diagram.ref;
    used.add(index);
    return { file: doc.file, startLine: startLine + 1 + index, endLine: startLine + 1 + index };
  });
}

function diagramFlows(doc: Doc, diagram: Diagram, kind: (to: string) => SourceKind): Flow[] {
  const keys = new Map(diagram.nodes.map((box) => [box.id, box.node]));
  const refs = edgeRefs(doc, diagram);
  return diagram.edges.flatMap((edge, index) => {
    const from = keys.get(edge.from);
    const to = keys.get(edge.to);
    if (edge.headless || !from || !to || from === to) return [];
    const evidence = { kind: kind(to), text: edge.label, ref: refs[index] as SourceRef, dashed: edge.dashed };
    return [{ from, to, evidence }];
  });
}

/** What may stand between two counterparts at the start of a bullet. */
const BETWEEN_COUNTERPARTS = /^(?:\s|[,/&]|\band\b|\([^()]*\))*$/;

/** The links that open a list item, and the text after its colon (or all of it, without one). */
function splitBullet(paragraph: Paragraph) {
  const urls: string[] = [];
  let rest: PhrasingContent[] | undefined;
  let leading = true;
  const lead = (node: PhrasingContent) => {
    if (node.type === 'link') {
      if (leading) urls.push(node.url);
    } else if (node.type === 'emphasis' || node.type === 'strong' || node.type === 'delete') {
      node.children.forEach(lead);
    } else if (node.type !== 'html' && node.type !== 'break') {
      leading &&= BETWEEN_COUNTERPARTS.test('value' in node ? node.value : textOf(node));
    }
  };
  for (const child of paragraph.children) {
    if (rest) {
      rest.push(child);
    } else if (child.type === 'text' && child.value.includes(':')) {
      rest = [{ type: 'text', value: child.value.slice(child.value.indexOf(':') + 1) }];
    } else {
      lead(child);
    }
  }
  const after: Paragraph = { type: 'paragraph', children: rest ?? paragraph.children };
  return { urls, after };
}

function bulletFlows(doc: Doc, page: MeshNode, sections: Section[], pages: Map<string, string>) {
  const flows: Flow[] = [];
  const indirect: IndirectFlow[] = [];
  for (const [heading, kind] of [
    ['Feeds into', 'feeds'],
    ['Ingests from', 'ingests'],
  ] as const) {
    const lists = sectionOf(sections, heading)?.nodes.filter((node) => node.type === 'list') ?? [];
    for (const item of lists.flatMap((list) => list.children as ListItem[])) {
      const first = item.children[0];
      if (first?.type !== 'paragraph') continue;
      const { urls, after } = splitBullet(first);
      const full = textOf({ type: 'listItem', children: [after, ...item.children.slice(1)] });
      for (const url of urls) {
        const target = resolveLink(doc.file, url);
        const other = target && pages.get(target.path);
        if (!other || other === page.key) continue;
        const [from, to] = kind === 'feeds' ? [page.key, other] : [other, page.key];
        const ref = refOf(doc, item);
        if (/^(?:only )?indirectly\b/i.test(full)) indirect.push({ from, to, text: full, ref });
        else flows.push({ from, to, evidence: { kind, text: full, ref } });
      }
    }
  }
  return { flows, indirect };
}

export function formatProblem({ severity, code, message, ref }: Problem): string {
  return `${severity} ${ref.file}:${ref.startLine} ${code}: ${message}`;
}

export interface Place {
  label: string;
  file: string;
  documented: boolean;
  /** What that place says about the hop. */
  evidence: Evidence[];
}

/**
 * Every place that should describe a hop: the master graph, then the flow section and local diagram
 * at each end. A flow bullet names its counterpart with a link, so it is only expected to name pages.
 */
export function hopPlaces(mesh: Pick<Mesh, 'nodes'>, hop: Pick<Hop, 'from' | 'to' | 'evidence'>): Place[] {
  const page = (key: string) => mesh.nodes.find((node) => node.key === key)?.page;
  const place = (label: string, file: string, ...kinds: SourceKind[]): Place => {
    const evidence = hop.evidence.filter((item) => item.ref.file === file && kinds.includes(item.kind));
    return { label, file, documented: evidence.length > 0, evidence };
  };
  const places = [place('README.md master graph', 'README.md', 'master')];
  for (const [end, other, heading, kind] of [
    [hop.from, hop.to, 'Feeds into', 'feeds'],
    [hop.to, hop.from, 'Ingests from', 'ingests'],
  ] as const) {
    const slug = page(end);
    if (!slug) continue;
    const file = `databases/${slug}.md`;
    if (page(other)) places.push(place(`${file} "${heading}"`, file, kind));
    places.push(place(`${file} "Local mesh"`, file, 'local-from', 'local-to'));
  }
  return places;
}

function checkLinks(corpus: Corpus, docs: Doc[], report: Report): void {
  const known = new Map(docs.map((doc) => [doc.file, anchorsOf(doc)]));
  const visit = (doc: Doc, node: Root | RootContent) => {
    if (node.type === 'link' || node.type === 'image') {
      const target = node.type === 'link' ? linkTarget(doc.file, node) : resolveLink(doc.file, node.url);
      const anchors = target && known.get(target.path);
      if (target && target.path !== '.' && !anchors && !corpus.exists(target.path)) {
        report('error', 'broken-link', refOf(doc, node), `The link to "${node.url}" points to a file that does not exist.`);
      } else if (anchors && target.fragment) {
        const fragment = safeDecode(target.fragment);
        // Line numbers and footnotes are GitHub's own anchors.
        if (!anchors.has(fragment) && !/^(?:L\d|user-content-)/.test(fragment)) {
          report('error', 'broken-link', refOf(doc, node), `The link to "${node.url}" points to a heading that does not exist.`);
        }
      }
    }
    if ('children' in node) for (const child of node.children) visit(doc, child);
  };
  for (const doc of docs) visit(doc, doc.tree);
}

export async function buildMesh(corpus: Corpus): Promise<{ mesh: Mesh; problems: Problem[] }> {
  const problems: Problem[] = [];
  const report: Report = (severity, code, ref, message) => problems.push({ severity, code, message, ref });
  const docs = [
    corpus.readme,
    corpus.contributing,
    corpus.databaseIndex,
    corpus.caseStudyIndex,
    ...corpus.databases,
    ...corpus.caseStudies,
  ];
  checkLinks(corpus, docs, report);
  if (!contributionSteps(corpus.contributing)) {
    const ref = { file: 'CONTRIBUTING.md', startLine: 1, endLine: 1 };
    report('error', 'missing-section', ref, 'There is no numbered list under "Adding a database page".');
  }

  const readmeRef = { file: 'README.md', startLine: 1, endLine: 1 };
  const master = await readDiagram(corpus.readme, corpus.readme.tree.children, readmeRef, report);
  // Without a readable graph, "not in the master graph" would only repeat that for every page.
  const unreadable = problems.some((problem) => problem.code === 'missing-diagram' || problem.code === 'diagram-syntax');
  const resolver = createResolver(corpus, master);
  problems.push(...resolver.problems);
  resolveBoxes(master, resolver);
  const nodes = resolver.nodes;
  const pagePaths = new Map(corpus.databases.map((doc) => [doc.file, pageSlug(doc.file)]));

  // The order of the comparison table is the order of the database pages.
  const indexRows = new Map<string, Record<string, string>>();
  const indexHeader = corpus.databaseIndex.tree.children.find((node) => node.type === 'table');
  for (const row of tableRows(corpus.databaseIndex.tree)) {
    const slug = links(row)
      .map((link) => pagePaths.get(resolveLink(corpus.databaseIndex.file, link.url)?.path ?? ''))
      .find(Boolean);
    if (!slug || indexHeader?.type !== 'table') continue;
    const names = indexHeader.children[0]?.children.map((cell) => textOf(cell)) ?? [];
    indexRows.set(slug, Object.fromEntries(names.map((name, at) => [name, textOf(row.children[at])])));
  }
  const readmeSlugs = new Set(
    tableRows(corpus.readme.tree)
      .flatMap((row) => links(row))
      .map((link) => pagePaths.get(resolveLink('README.md', link.url)?.path ?? '')),
  );

  const flows: Flow[] = diagramFlows(corpus.readme, master, () => 'master');
  const indirect: IndirectFlow[] = [];
  const databases: DatabasePage[] = [];
  const order = [...indexRows.keys()];
  const rank = (doc: Doc) => (order.indexOf(pageSlug(doc.file)) + 1 || order.length + 1);
  const databaseDocs = [...corpus.databases].sort((a, b) => rank(a) - rank(b));

  for (const doc of databaseDocs) {
    const slug = pageSlug(doc.file);
    const ref = refOf(doc, doc.tree);
    const { title, summary, sections } = splitPage(doc);
    for (const name of DATABASE_SECTIONS) {
      if (!sectionOf(sections, name)) report('error', 'missing-section', ref, `The "${name}" section is missing.`);
    }
    const tables = [
      ['README.md', readmeSlugs.has(slug)],
      ['databases/README.md', indexRows.has(slug)],
    ] as const;
    for (const [file, listed] of tables) {
      if (!listed) report('error', 'page-not-listed', ref, `This page is not in the database table of ${file}.`);
    }
    const node = nodes.find((candidate) => candidate.page === slug);
    if (!node && !unreadable) {
      report('error', 'page-not-in-master-graph', ref, 'No box of the README.md master graph stands for this database.');
    }

    const mesh = sectionOf(sections, 'Local mesh');
    const localDiagram = mesh ? await readDiagram(doc, mesh.nodes, mesh.ref, report) : emptyDiagram(ref);
    resolveBoxes(localDiagram, resolver);
    flows.push(...diagramFlows(doc, localDiagram, (to) => (to === node?.key ? 'local-to' : 'local-from')));
    if (node) {
      const bullets = bulletFlows(doc, node, sections, pagePaths);
      flows.push(...bullets.flows);
      indirect.push(...bullets.indirect);
    }

    const glance = sectionOf(sections, 'At a glance');
    databases.push({
      slug,
      title,
      summary,
      glance: tableRows(asRoot(glance?.nodes ?? [])).map((row) => [
        textOf(row.children[0]),
        row.children[1]?.children ?? [],
      ]),
      sections,
      index: indexRows.get(slug) ?? {},
      localDiagram,
      ref,
    });
  }

  const caseStudies: CaseStudy[] = [];
  const listedStudies = new Set(
    links(corpus.caseStudyIndex.tree).map((link) => resolveLink(corpus.caseStudyIndex.file, link.url)?.path),
  );
  // The order of the index table: the first listed study with a story is told on the home page.
  const studyOrder = tableRows(corpus.caseStudyIndex.tree)
    .flatMap((row) => links(row))
    .map((link) => resolveLink(corpus.caseStudyIndex.file, link.url)?.path);
  const listed = (doc: Doc) => studyOrder.indexOf(doc.file) + 1 || studyOrder.length + 1;
  for (const doc of [...corpus.caseStudies].sort((a, b) => listed(a) - listed(b))) {
    const ref = refOf(doc, doc.tree);
    const { title, summary, sections } = splitPage(doc);
    for (const name of CASE_SECTIONS) {
      if (!sectionOf(sections, name)) report('error', 'missing-section', ref, `The "${name}" section is missing.`);
    }
    // What the home page takes from a study is read from the first such section.
    for (const name of ['State per database', 'The story']) {
      const [, second] = sections.filter((section) => section.heading.startsWith(name));
      if (second) report('error', 'duplicate-section', second.ref, `There is a second "${name}" section; only the first is read.`);
    }
    if (!listedStudies.has(doc.file)) {
      report('error', 'page-not-listed', ref, 'This case study is not listed in case-studies/README.md.');
    }
    const rows = (name: string) => tableRows(asRoot(sectionOf(sections, name)?.nodes ?? []));
    /** A table cell naming a database, by link or by name. */
    const named = (cell: RootContent | undefined) => {
      if (!cell) return { name: '' };
      const name = textOf(cell);
      const target = links(cell)[0] && resolveLink(doc.file, links(cell)[0]!.url);
      const slug = target && pagePaths.get(target.path);
      const node = nodes.find((candidate) => slug && candidate.page === slug)?.key ?? resolver.resolve({ lines: [name] });
      return { name, ...(node && { node }) };
    };
    const journeySection = sectionOf(sections, "The record's journey");
    const journey = journeySection
      ? await readDiagram(doc, journeySection.nodes, journeySection.ref, report)
      : emptyDiagram(ref);
    resolveBoxes(journey, resolver);
    /** The status of a database's boxes in the journey, when they give exactly one. */
    const statusOf = (key: string | undefined) => {
      const found = new Set(
        journey.nodes.flatMap((box) => (key && box.node === key && box.status && STATUSES.has(box.status) ? [box.status] : [])),
      );
      return found.size === 1 ? ([...found][0] as Status) : undefined;
    };
    const timeline = rows('Timeline').map((row) => ({
      date: textOf(row.children[0]),
      ...named(row.children[1]),
      event: row.children[2]?.children ?? [],
    }));
    const statesSection = sectionOf(sections, 'State per database');
    const statesHeading = statesSection?.heading ?? 'State per database';
    const asOf = /\(as of\s+([^)]+)\)/i.exec(statesHeading)?.[1]?.trim();
    const storySection = sectionOf(sections, 'The story');
    const story = storySection && readStory(doc, storySection, timeline, named, report);
    if (story && statesSection) checkStates(doc, statesSection, report);
    caseStudies.push({
      slug: pageSlug(doc.file),
      title,
      summary,
      record: rows('The record').map((row) => [textOf(row.children[0]), row.children[1]?.children ?? []]),
      timeline,
      states: {
        heading: statesHeading,
        ...(asOf && { asOf }),
        rows: rows('State per database').map((row) => {
          const database = named(row.children[0]);
          const status = statusOf(database.node);
          return {
            ...database,
            state: row.children[1]?.children ?? [],
            wrong: row.children[2]?.children ?? [],
            ...(status && { status }),
          };
        }),
      },
      ...(story && { story }),
      journey,
      sections,
      ref,
    });
  }

  // A hop is every place that draws or describes a flow from one node to another.
  const grouped = new Map<string, Flow[]>();
  for (const flow of flows) {
    const slug = `${flow.from}--${flow.to}`;
    grouped.set(slug, [...(grouped.get(slug) ?? []), flow]);
  }
  const hops: Hop[] = [...grouped].map(([slug, members]) => {
    const { from, to } = members[0]!;
    const evidence = members
      .map((flow) => flow.evidence)
      .sort((a, b) => SOURCE_ORDER.indexOf(a.kind) - SOURCE_ORDER.indexOf(b.kind));
    const statements = evidence.flatMap(extractEffects);
    const fields = Object.fromEntries(
      FIELDS.map(({ id }) => [id, foldField(statements.filter((statement) => statement.field === id), id)]),
    ) as Record<FieldId, FieldCell>;
    return {
      slug,
      from,
      to,
      dashed: evidence.some((item) => item.dashed),
      inMaster: evidence.some((item) => item.kind === 'master'),
      evidence,
      fields,
      caseStudies: [],
    };
  });

  for (const study of caseStudies) {
    const keys = new Map(study.journey.nodes.map((box) => [box.id, box.node]));
    for (const edge of study.journey.edges) {
      if (edge.headless) continue;
      const hop = hops.find((candidate) => candidate.from === keys.get(edge.from) && candidate.to === keys.get(edge.to));
      if (hop && !hop.caseStudies.includes(study.slug)) hop.caseStudies.push(study.slug);
    }
    // A journey that was not read has its own error.
    if (study.journey.nodes.length && !hops.some((hop) => hop.caseStudies.includes(study.slug))) {
      const ref = { ...study.journey.ref, file: `case-studies/${study.slug}.md` };
      report('warning', 'journey-not-on-map', ref, 'No edge of this journey is a flow of the mesh; name each box after its database.');
    }
  }

  const nameOf = (key: string) => nodes.find((node) => node.key === key)?.name ?? key;
  for (const hop of hops) {
    const name = `${nameOf(hop.from)} → ${nameOf(hop.to)}`;
    // Point at a flow bullet when there is one: it is the most readable description.
    const described = hop.evidence.find((item) => item.kind === 'feeds' || item.kind === 'ingests') ?? hop.evidence[0]!;
    const missing = hopPlaces({ nodes }, hop).filter((place) => !place.documented);
    if (missing.length) {
      report('warning', 'flow-drift', described.ref, `${name} is described here but missing from: ${missing.map((place) => place.label).join(', ')}.`);
    }
    const solid = hop.evidence.find((item) => item.dashed === false);
    if (hop.dashed && solid) {
      report('warning', 'line-style-drift', solid.ref, `${name} is drawn solid here and dashed in another diagram.`);
    }
  }

  for (const study of caseStudies) {
    const file = `case-studies/${study.slug}.md`;
    for (const row of study.states.rows) {
      const slug = nodes.find((node) => node.key === row.node)?.page;
      const page = databases.find((candidate) => candidate.slug === slug);
      const issues = page && sectionOf(page.sections, 'Known data-quality issues');
      if (!page || !issues) continue;
      const linked = links(asRoot(issues.nodes)).some(
        (link) => resolveLink(`databases/${page.slug}.md`, link.url)?.path === file,
      );
      if (!linked) {
        report('warning', 'case-study-not-linked', issues.ref, `"Known data-quality issues" does not link to ${file}, which involves this database.`);
      }
    }
  }

  problems.sort((a, b) => a.ref.file.localeCompare(b.ref.file) || a.ref.startLine - b.ref.startLine);
  return { mesh: { nodes, groups: master.groups, hops, indirect, databases, caseStudies }, problems };
}
