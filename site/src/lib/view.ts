/** Small helpers shared by the pages. */
import { FIELDS, type Field } from './effects.ts';
import type { LaidOut } from './layout.ts';
import { layoutDiagram, wrap } from './layout.ts';
import type { Diagram, Hop, Mesh, SourceKind } from './model.ts';

export const nameOf = (mesh: Mesh, key: string): string => mesh.nodes.find((node) => node.key === key)?.name ?? key;

export const hopName = (mesh: Mesh, hop: { from: string; to: string }): string =>
  `${nameOf(mesh, hop.from)} → ${nameOf(mesh, hop.to)}`;

export const KINDS: Record<SourceKind, string> = {
  master: 'master graph',
  'local-from': 'local mesh',
  'local-to': 'local mesh',
  feeds: '“Feeds into”',
  ingests: '“Ingests from”',
};

/** Field by field: the flows that document it, and how many do not. */
export const fieldIndex = (mesh: Mesh): { field: Field; documented: Hop[]; undocumented: number }[] =>
  FIELDS.map((field) => {
    const documented = mesh.hops.filter((hop) => hop.fields[field.id].primary !== null);
    return { field, documented, undocumented: mesh.hops.length - documented.length };
  });

/** The home map: names set in large serif type, joined by curves. */
export const MAP_TEXT = { char: 11.5, line: 27, padX: 20, padY: 26 };

export const layoutMesh = (mesh: Mesh): Promise<LaidOut> =>
  layoutDiagram(
    mesh.nodes.map((node) => ({ id: node.key, lines: wrap(node.name, 14), group: node.group })),
    mesh.hops.map((hop) => ({ from: hop.from, to: hop.to })),
    { groups: mesh.groups.map((group) => group.id), curves: true, text: MAP_TEXT },
  );

export const layoutLabelled = (diagram: Diagram): Promise<LaidOut> => layoutDiagram(diagram.nodes, diagram.edges);
