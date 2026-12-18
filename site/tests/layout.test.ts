import { describe, expect, it } from 'vitest';
import { layoutDiagram } from '../src/lib/layout.ts';
import { buildMesh } from '../src/lib/mesh.ts';
import { distanceTo, HIT, markPoints } from '../src/lib/svg.ts';
import { layoutMesh, MAP_TEXT } from '../src/lib/view.ts';
import { fixture } from './helpers.ts';

describe('layoutDiagram', () => {
  it("places every node in its group's column", async () => {
    const { mesh } = await buildMesh(fixture());
    const laid = await layoutDiagram(
      mesh.nodes.map((node) => ({ id: node.key, lines: [node.name], group: node.group })),
      mesh.hops.map((hop) => ({ from: hop.from, to: hop.to })),
      { groups: mesh.groups.map((group) => group.id) },
    );
    expect(laid.nodes).toHaveLength(11);
    expect(laid.edges).toHaveLength(23);
    expect(laid.columns.map((column) => column.id)).toEqual(mesh.groups.map((group) => group.id));
    for (const node of laid.nodes) {
      const column = laid.columns.find((candidate) => candidate.id === mesh.nodes.find((n) => n.key === node.id)?.group);
      expect(node.x).toBeGreaterThanOrEqual(column!.x);
      expect(node.x + node.width).toBeLessThanOrEqual(column!.x + column!.width);
    }
    laid.columns.slice(1).forEach((column, index) => {
      const previous = laid.columns[index]!;
      expect(column.x).toBeGreaterThanOrEqual(previous.x + previous.width);
    });
    for (const edge of laid.edges) expect(edge.points.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps labels inside the drawing and lists no columns without groups', async () => {
    const laid = await layoutDiagram(
      [{ id: 'a', lines: ['A'] }, { id: 'b', lines: ['B'] }],
      [{ from: 'a', to: 'b', label: 'lossy conversion: title and package coordinates dropped' }],
    );
    expect(laid.columns).toEqual([]);
    const label = laid.edges[0]!.label!;
    expect(label.lines.length).toBeGreaterThan(1);
    expect(label.lines.join(' ')).toBe('lossy conversion: title and package coordinates dropped');
    expect(label.x).toBeGreaterThanOrEqual(0);
    expect(label.x + label.width).toBeLessThanOrEqual(laid.width);
  });
});

describe('the curves of the mesh map', () => {
  it('passes no curve through the name of a database that is not one of its ends', async () => {
    const { mesh } = await buildMesh(fixture());
    const laid = await layoutMesh(mesh);
    expect(laid.edges.filter((edge) => edge.points.length > 16)).toHaveLength(mesh.hops.length);
    for (const edge of laid.edges) {
      for (const node of laid.nodes.filter((box) => box.id !== edge.from && box.id !== edge.to)) {
        const width = Math.max(...node.lines.map((line) => line.length)) * MAP_TEXT.char;
        const left = node.x + (node.width - width) / 2;
        const inside = edge.points.filter(
          (point, index) =>
            index > 0 &&
            point.x > left && point.x < left + width && point.y > node.y + 4 && point.y < node.y + node.lines.length * MAP_TEXT.line,
        );
        expect(inside, `${edge.from} to ${edge.to} through ${node.id}`).toEqual([]);
      }
    }
  });

  it('changes nothing without its options: straight segments and the old box sizes', async () => {
    const laid = await layoutDiagram(
      [{ id: 'a', lines: ['A rather long name', 'and more'] }, { id: 'b', lines: ['B'] }, { id: 'c', lines: ['C'] }],
      [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }],
    );
    expect(laid.nodes.map((node) => [node.width, node.height])).toEqual([[165, 56], [96, 38], [96, 38]]);
    for (const { points } of laid.edges) {
      expect(points.length).toBeLessThan(8);
      points.slice(1).forEach((point, index) => {
        expect(Math.min(Math.abs(point.x - points[index]!.x), Math.abs(point.y - points[index]!.y))).toBeLessThan(0.01);
      });
    }
  });
});

describe('clicking the map', () => {
  it("puts every flow's mark where it covers no other flow's line or mark", async () => {
    const { mesh } = await buildMesh(fixture());
    const lines = (await layoutMesh(mesh)).edges.map((edge) => edge.points);
    const marks = markPoints(lines);
    marks.forEach((mark, index) => {
      expect(distanceTo(mark, lines[index]!)).toBeLessThan(0.1);
      lines.forEach((line, other) => {
        if (other !== index) expect(distanceTo(mark, line), mesh.hops[index]!.slug).toBeGreaterThan(HIT.mark);
      });
      marks.slice(0, index).forEach((earlier) => {
        expect(Math.hypot(mark.x - earlier.x, mark.y - earlier.y), mesh.hops[index]!.slug).toBeGreaterThan(2 * HIT.mark);
      });
    });
  });

  it('selects the flow whose line is clicked', async () => {
    const { mesh } = await buildMesh(fixture());
    const lines = (await layoutMesh(mesh)).edges.map((edge) => edge.points);
    // MeshGraph paints every wide hit area first, then each flow's narrow one with its line, in order.
    const pick = (point: { x: number; y: number }) => {
      const at = (width: number) => lines.findLastIndex((line) => distanceTo(point, line) <= width / 2);
      const top = at(HIT.core);
      return top >= 0 ? top : at(HIT.area);
    };
    lines.forEach((line, index) => {
      let total = 0;
      let wrong = 0;
      for (let segment = 1; segment < line.length; segment++) {
        const [a, b] = [line[segment - 1]!, line[segment]!];
        for (let step = 0, steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)); step < steps; step++) {
          total++;
          if (pick({ x: a.x + ((b.x - a.x) * step) / steps, y: a.y + ((b.y - a.y) * step) / steps }) !== index) wrong++;
        }
      }
      expect(wrong / total, mesh.hops[index]!.slug).toBeLessThan(0.1);
    });
  });
});

describe('markPoints', () => {
  it('takes the middle of the longest segment when nothing is in the way', () => {
    expect(markPoints([[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 100 }]])).toEqual([{ x: 10, y: 50 }]);
  });
});
