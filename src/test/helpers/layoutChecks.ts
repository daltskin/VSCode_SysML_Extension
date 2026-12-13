/**
 * Properties every diagram layout must have, automatic or placed by hand:
 * siblings apart, children inside their parents, edges orthogonal and on
 * their ends, and no edge through a node it does not belong to.
 */
import * as assert from 'assert';
import type { Box, LaidOutDiagram, LaidOutNode, Point } from '../../diagram/layout/layout';
import { routeCrossings } from '../../diagram/layout/orthogonalRouter';
import type { Rendered } from './notationFixtures';

/** The value, failing the test when it is missing. */
export function must<T>(value: T | undefined | null, what: string): T {
    assert.ok(value !== undefined && value !== null, `missing ${what}`);
    return value;
}

export const overlaps = (a: Box, b: Box): boolean =>
    a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;

export const inside = (inner: Box, outer: Box): boolean =>
    inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5
    && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;

export const onBoundary = (p: Point, b: Box, tolerance = 1.5): boolean => {
    const inX = p.x >= b.x - tolerance && p.x <= b.x + b.width + tolerance;
    const inY = p.y >= b.y - tolerance && p.y <= b.y + b.height + tolerance;
    const nearVertical = Math.abs(p.x - b.x) <= tolerance || Math.abs(p.x - b.x - b.width) <= tolerance;
    const nearHorizontal = Math.abs(p.y - b.y) <= tolerance || Math.abs(p.y - b.y - b.height) <= tolerance;
    return inX && inY && (nearVertical || nearHorizontal);
};

/** Every node of a layout with its parent, depth first. */
export function allNodes(layout: LaidOutDiagram): { node: LaidOutNode; parent?: LaidOutNode }[] {
    const out: { node: LaidOutNode; parent?: LaidOutNode }[] = [];
    const visit = (node: LaidOutNode, parent?: LaidOutNode): void => {
        out.push({ node, parent });
        node.children.forEach(child => visit(child, node));
    };
    layout.nodes.forEach(node => visit(node));
    return out;
}

/** The properties every layout must have, automatic or placed by hand. */
export function assertWellFormed(r: Rendered, label: string): void {
    const nodes = r.scene.nodes;
    for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
            if (nodes[i].parentId !== nodes[j].parentId) continue;
            assert.ok(!overlaps(nodes[i].box, nodes[j].box), `${label}: ${nodes[i].id} overlaps ${nodes[j].id}`);
        }
    }
    for (const node of nodes) {
        const parent = node.parentId ? nodes.find(n => n.id === node.parentId) : undefined;
        if (parent) assert.ok(inside(node.box, parent.box), `${label}: ${node.id} lies inside ${parent.id}`);
        else assert.ok(inside(node.box, r.layout.frame.box), `${label}: ${node.id} lies inside the view frame`);
        if (!node.parentId) assert.ok(!overlaps(node.box, r.layout.frame.tab.box), `${label}: ${node.id} clear of the name tab`);
    }
    const boxOf = (id: string): Box | undefined => nodes.find(n => n.id === id)?.box ?? r.scene.ports.find(p => p.id === id)?.box;
    for (const edge of r.scene.edges) {
        assert.ok(edge.points.length >= 2, `${label}: ${edge.id} is routed`);
        assert.ok(onBoundary(edge.points[0], must(boxOf(edge.source), edge.source)), `${label}: ${edge.id} starts on ${edge.source}`);
        assert.ok(onBoundary(edge.points[edge.points.length - 1], must(boxOf(edge.target), edge.target)), `${label}: ${edge.id} ends on ${edge.target}`);
        for (let k = 1; k < edge.points.length; k++) {
            const a = edge.points[k - 1];
            const b = edge.points[k];
            assert.ok(Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5, `${label}: ${edge.id} is orthogonal`);
        }
    }
}

/** Leaf nodes an edge passes through that are not its ends or around its ends. */
export function nodesCrossed(r: Rendered): string[] {
    const nodes = r.scene.nodes;
    const ownerOf = new Map(r.scene.ports.map(p => [p.id, p.nodeId]));
    const ancestors = (id: string): Set<string> => {
        const out = new Set<string>();
        for (let current: string | undefined = ownerOf.get(id) ?? id; current; current = nodes.find(n => n.id === current)?.parentId) out.add(current);
        return out;
    };
    const crossed: string[] = [];
    for (const edge of r.scene.edges) {
        const ends = new Set([...ancestors(edge.source), ...ancestors(edge.target)]);
        for (const node of nodes) {
            if (ends.has(node.id)) continue;
            if (routeCrossings(edge.points, [node.box])) crossed.push(`${edge.id} through ${node.id}`);
        }
    }
    return crossed;
}

