import type { Link, RootContent } from 'mdast';

export type { RootContent };

export type FieldId = 'title' | 'package' | 'cpe' | 'cvss' | 'ranges' | 'exploitation' | 'review';
export type Effect = 'kept' | 'added' | 'altered' | 'filtered' | 'dropped' | 'absent' | 'mentioned';
/** Listed in precedence order: the first statement in this order decides a field's primary effect. */
export type SourceKind = 'master' | 'local-from' | 'local-to' | 'feeds' | 'ingests';

export interface SourceRef {
  /** Repository-relative path. */
  file: string;
  /** 1-based. */
  startLine: number;
  endLine: number;
}
export interface Evidence {
  kind: SourceKind;
  text: string;
  ref: SourceRef;
  dashed?: boolean;
}
export interface Statement {
  field: FieldId;
  effect: Effect;
  quote: string;
  evidence: Evidence;
}
export interface FieldCell {
  field: FieldId;
  /** null means "Not documented". */
  primary: Effect | null;
  also: Effect[];
  statements: Statement[];
}
export interface MeshNode {
  key: string;
  name: string;
  detail?: string;
  group: string;
  page?: string;
}
export interface Hop {
  slug: string;
  from: string;
  to: string;
  dashed: boolean;
  inMaster: boolean;
  evidence: Evidence[];
  fields: Record<FieldId, FieldCell>;
  caseStudies: string[];
}
export interface IndirectFlow {
  from: string;
  to: string;
  text: string;
  ref: SourceRef;
}
export interface Section {
  heading: string;
  /** The fragment GitHub gives the heading. */
  anchor: string;
  nodes: RootContent[];
  ref: SourceRef;
}
export interface DatabasePage {
  slug: string;
  title: string;
  summary: RootContent[];
  glance: [string, RootContent[]][];
  sections: Section[];
  index: Record<string, string>;
  localDiagram: Diagram;
  ref: SourceRef;
}
/** What a case study says a record held in one field at one step. */
export type RecordState = 'present' | 'empty' | 'wrong' | 'sidelined' | 'undocumented';
export type Status = 'OK' | 'DEGRADED' | 'DILUTED' | 'MISSING';
export interface RecordCell {
  field: FieldId;
  state: RecordState;
  value: RootContent[];
  /** The author says that this step changed it. */
  changed: boolean;
}
export interface StoryStep {
  heading: string;
  date: string;
  node?: string;
  name: string;
  /** The first stop; the first time at this database; a later stop at a database seen before. */
  turn: 'start' | 'arrival' | 'again';
  body: RootContent[];
  record: RecordCell[];
  /** The links of the matching Timeline row. */
  sources: Link[];
  ref: SourceRef;
}
export interface Mistake {
  statement: RootContent[];
  figure: string;
}
export interface Story {
  headline: string;
  lead: RootContent[];
  facts: [string, RootContent[]][];
  steps: StoryStep[];
  mistakes?: { over: Mistake; misses: Mistake };
  ref: SourceRef;
}
export interface CaseStudy {
  slug: string;
  title: string;
  summary: RootContent[];
  record: [string, RootContent[]][];
  timeline: { date: string; node?: string; name: string; event: RootContent[] }[];
  states: {
    heading: string;
    /** From "(as of …)" in the heading. */
    asOf?: string;
    rows: { node?: string; name: string; state: RootContent[]; wrong: RootContent[]; status?: Status }[];
  };
  story?: Story;
  journey: Diagram;
  sections: Section[];
  ref: SourceRef;
}
export interface Diagram {
  groups: { id: string; title: string }[];
  nodes: { id: string; lines: string[]; node?: string; group?: string; status?: string }[];
  edges: { from: string; to: string; label: string; dashed: boolean; headless?: boolean }[];
  ref: SourceRef;
}
export interface Mesh {
  nodes: MeshNode[];
  groups: { id: string; title: string }[];
  hops: Hop[];
  indirect: IndirectFlow[];
  databases: DatabasePage[];
  caseStudies: CaseStudy[];
}
export interface Problem {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  ref: SourceRef;
}
