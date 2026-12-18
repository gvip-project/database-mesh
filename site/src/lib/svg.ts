/** Path data for the diagrams. */
type Point = { x: number; y: number };

const round = (value: number) => Math.round(value * 10) / 10;

export function linePath(points: Point[]): string {
  return points.map((point, index) => `${index ? 'L' : 'M'}${round(point.x)} ${round(point.y)}`).join(' ');
}

export function arrowHead(points: Point[]): string {
  const tip = points.at(-1)!;
  const tail = points.at(-2)!;
  const length = Math.hypot(tip.x - tail.x, tip.y - tail.y) || 1;
  const [dx, dy] = [(tip.x - tail.x) / length, (tip.y - tail.y) / length];
  const base = { x: tip.x - dx * 9, y: tip.y - dy * 9 };
  return `${linePath([tip, { x: base.x - dy * 4.5, y: base.y + dx * 4.5 }, { x: base.x + dy * 4.5, y: base.y - dx * 4.5 }])} Z`;
}

/**
 * What can be clicked on a map flow: the radius of its lens mark, and the widths of the transparent
 * strokes around its line. The wide areas lie under every line; the narrow core is painted with its line.
 */
export const HIT = { mark: 9, core: 5, area: 10 };

export function distanceTo(point: Point, line: Point[]): number {
  let best = Infinity;
  for (let index = 1; index < line.length; index++) {
    const [a, b] = [line[index - 1]!, line[index]!];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const along = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(point.x - a.x - along * dx, point.y - a.y - along * dy));
  }
  return best;
}

/** The middle of the longest segment: the clearest place to mark a line that has nothing near it. */
function midpoint(points: Point[]): Point {
  let best = { length: -1, x: points[0]!.x, y: points[0]!.y };
  for (let index = 1; index < points.length; index++) {
    const [a, b] = [points[index - 1]!, points[index]!];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > best.length) best = { length, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  return { x: best.x, y: best.y };
}

/** Points every few units along a line. */
function along(points: Point[], spacing = 4): Point[] {
  return points.slice(1).flatMap((b, index) => {
    const a = points[index]!;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / spacing));
    return Array.from({ length: steps }, (_, step) => ({ x: a.x + ((b.x - a.x) * step) / steps, y: a.y + ((b.y - a.y) * step) / steps }));
  });
}

/**
 * Where to mark each line: as near the middle of its longest segment as it can be
 * without covering another line or an earlier mark, so that a click on a mark means its own line.
 */
export function markPoints(lines: Point[][]): Point[] {
  const marks: Point[] = [];
  lines.forEach((line, index) => {
    const preferred = midpoint(line);
    /** Positive when the mark would be free of everything; the larger, the freer. */
    const room = (point: Point) =>
      Math.min(
        ...lines.map((other, at) => (at === index ? Infinity : distanceTo(point, other) - HIT.mark - 1)),
        ...marks.map((mark) => Math.hypot(point.x - mark.x, point.y - mark.y) - 2 * HIT.mark - 1),
      );
    const candidates = [preferred, ...along(line)]
      .map((point) => ({ point, room: room(point), off: Math.hypot(point.x - preferred.x, point.y - preferred.y) }))
      .sort((a, b) => Math.min(b.room, 0) - Math.min(a.room, 0) || a.off - b.off);
    const { x, y } = candidates[0]!.point;
    marks.push({ x: round(x), y: round(y) });
  });
  return marks;
}
