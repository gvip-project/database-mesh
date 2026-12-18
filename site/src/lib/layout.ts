/** Positions a flow diagram at build time, so that it can be written out as SVG. */
import ELK, { type ElkNode } from 'elkjs/lib/elk.bundled.js';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface LaidOut {
  width: number;
  height: number;
  nodes: (Box & { id: string; lines: string[] })[];
  edges: { from: string; to: string; points: { x: number; y: number }[]; label?: Box & { lines: string[] } }[];
  /** One per group that has nodes, left to right. */
  columns: { id: string; x: number; width: number }[];
}

export const NODE_LINE = 18;
export const LABEL_LINE = 14;
/** Room above the drawing for the column titles. */
export const HEADER = 32;

export function wrap(text: string, length = 24): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ').filter(Boolean)) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + word.length < length) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

const widest = (lines: string[]) => Math.max(0, ...lines.map((line) => line.length));

type Point = { x: number; y: number };

/** A point of the Bézier curve with these control points. */
function bezier(controls: Point[], t: number): Point {
  let points = controls;
  while (points.length > 1) {
    points = points.slice(1).map((b, index) => {
      const a = points[index]!;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    });
  }
  return points[0]!;
}

/** Turns ELK's spline (a start point, then groups of three) into points along it, so that it draws like any line. */
function sample(controls: Point[]): Point[] {
  const points = [controls[0]!];
  for (let at = 0; at + 1 < controls.length; at += 3) {
    const curve = controls.slice(at, at + 4);
    for (let step = 1; step <= 16; step++) {
      const point = bezier(curve, step / 16);
      const last = points.at(-1)!;
      // An arrow head takes its direction from the last two points, which must differ.
      if (Math.hypot(point.x - last.x, point.y - last.y) > 0.01) points.push(point);
    }
  }
  return points;
}

export async function layoutDiagram(
  nodes: { id: string; lines: string[]; group?: string }[],
  edges: { from: string; to: string; label?: string }[],
  options: {
    groups?: string[];
    /** Curved edges instead of right angles. */
    curves?: boolean;
    /** The size of the type in the boxes, when it is not the diagrams' own. */
    text?: { char: number; line: number; padX: number; padY: number };
  } = {},
): Promise<LaidOut> {
  const groups = options.groups ?? [];
  const { curves, text } = options;
  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '34',
      'elk.spacing.edgeNode': '18',
      'elk.spacing.edgeEdge': '12',
      'elk.layered.spacing.nodeNodeBetweenLayers': '64',
      'elk.layered.spacing.edgeNodeBetweenLayers': '24',
      'elk.layered.spacing.edgeEdgeBetweenLayers': '10',
      'elk.padding': '[top=12,left=12,bottom=12,right=12]',
      ...(curves && {
        'elk.edgeRouting': 'SPLINES',
        'elk.spacing.nodeNode': '36',
        'elk.spacing.edgeEdge': '18',
        'elk.layered.spacing.nodeNodeBetweenLayers': '60',
        'elk.layered.spacing.edgeEdgeBetweenLayers': '18',
      }),
      ...(groups.length && { 'elk.partitioning.activate': 'true' }),
    },
    children: nodes.map((node) => ({
      id: node.id,
      width: Math.max(96, Math.ceil(widest(node.lines) * (text?.char ?? 7.6)) + (text?.padX ?? 28)),
      height: node.lines.length * (text?.line ?? NODE_LINE) + (text?.padY ?? 20),
      ...(groups.length && {
        layoutOptions: { 'elk.partitioning.partition': String(Math.max(0, groups.indexOf(node.group ?? ''))) },
      }),
    })),
    edges: edges.map((edge, index) => {
      const lines = wrap(edge.label ?? '');
      return {
        id: `e${index}`,
        sources: [edge.from],
        targets: [edge.to],
        ...(lines.length && {
          labels: [{ text: edge.label!, width: Math.ceil(widest(lines) * 6.4) + 8, height: lines.length * LABEL_LINE }],
        }),
      };
    }),
  };

  const laid = await new ELK().layout(graph);
  const top = groups.length ? HEADER : 0;
  const placed = (laid.children ?? []).map((child, index) => ({
    id: child.id,
    lines: nodes[index]!.lines,
    x: child.x!,
    y: child.y! + top,
    width: child.width!,
    height: child.height!,
  }));
  const columns = groups.flatMap((id) => {
    const members = placed.filter((box) => nodes.find((node) => node.id === box.id)?.group === id);
    if (!members.length) return [];
    const x = Math.min(...members.map((box) => box.x));
    return [{ id, x, width: Math.max(...members.map((box) => box.x + box.width)) - x }];
  });

  return {
    width: laid.width!,
    height: laid.height! + top,
    nodes: placed,
    columns,
    edges: edges.map((edge, index) => {
      const result = laid.edges![index]!;
      const points = (result.sections ?? []).flatMap((section) => {
        const own = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
        return curves ? sample(own) : own;
      });
      const label = result.labels?.[0];
      return {
        from: edge.from,
        to: edge.to,
        points: points.map((point) => ({ x: point.x, y: point.y + top })),
        ...(label && {
          label: {
            lines: wrap(edge.label!),
            x: label.x!,
            y: label.y! + top,
            width: label.width!,
            height: label.height!,
          },
        }),
      };
    }),
  };
}
