/**
 * Positions placed by hand (phase 5): dragged nodes keep their place, new
 * nodes find a free one, parents grow around dragged children, edges are
 * routed again around nodes with orthogonal segments, line jumps sit exactly
 * at crossings, and the layout file round-trips.
 */
import * as assert from 'assert';
import type { Box, LaidOutDiagram, LaidOutNode, Point } from '../diagram/layout/layout';
import { findLineJumps } from '../diagram/layout/lineJumps';
import { routeCrossings, routeOrthogonal } from '../diagram/layout/orthogonalRouter';
import {
    parseLayoutFile, serializeLayoutFile, snapshotPositions, withoutNode, withViewPositions, type ViewPositions,
} from '../diagram/layout/positions';
import type { SceneNodeInfo } from '../diagram/notation/scene';
import { fixtureNames, renderFixture, type Rendered } from './helpers/notationFixtures';

/** The value, failing the test when it is missing. */
function must<T>(value: T | undefined | null, what: string): T {
    assert.ok(value !== undefined && value !== null, `missing ${what}`);
    return value;
}

const overlaps = (a: Box, b: Box): boolean =>
    a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;

const inside = (inner: Box, outer: Box): boolean =>
    inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5
    && inner.x + inner.width <= outer.x + outer.width + 0.5 && inner.y + inner.height <= outer.y + outer.height + 0.5;

const onBoundary = (p: Point, b: Box, tolerance = 1.5): boolean => {
    const inX = p.x >= b.x - tolerance && p.x <= b.x + b.width + tolerance;
    const inY = p.y >= b.y - tolerance && p.y <= b.y + b.height + tolerance;
    const nearVertical = Math.abs(p.x - b.x) <= tolerance || Math.abs(p.x - b.x - b.width) <= tolerance;
    const nearHorizontal = Math.abs(p.y - b.y) <= tolerance || Math.abs(p.y - b.y - b.height) <= tolerance;
    return inX && inY && (nearVertical || nearHorizontal);
};

/** Every node of a layout with its parent, depth first. */
function allNodes(layout: LaidOutDiagram): { node: LaidOutNode; parent?: LaidOutNode }[] {
    const out: { node: LaidOutNode; parent?: LaidOutNode }[] = [];
    const visit = (node: LaidOutNode, parent?: LaidOutNode): void => {
        out.push({ node, parent });
        node.children.forEach(child => visit(child, node));
    };
    layout.nodes.forEach(node => visit(node));
    return out;
}

/** The properties every layout must have, automatic or placed by hand. */
function assertWellFormed(r: Rendered, label: string): void {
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
function nodesCrossed(r: Rendered): string[] {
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

const relative = (r: Rendered, node: SceneNodeInfo): Point => {
    const parent = node.parentId ? must(r.scene.nodes.find(n => n.id === node.parentId), node.parentId).box : r.layout.frame.box;
    return { x: node.box.x - parent.x, y: node.box.y - parent.y };
};

suite('Diagram positions: dragging a node in every fixture', () => {
    for (const name of fixtureNames()) {
        test(`${name}: each movable node dragged keeps a well-formed layout`, async () => {
            const automatic = await renderFixture(name);
            const movable = allNodes(automatic.layout).filter(({ parent }) => !parent?.node.lanes && !parent?.node.regions);
            for (const { node } of movable.slice(0, 6)) {
                const id = node.node.id;
                const positions = snapshotPositions(automatic.layout, { [id]: { x: 140, y: 90 } });
                const moved = await renderFixture(name, {}, positions);
                const label = `${name} with ${id} moved`;
                assertWellFormed(moved, label);
                assert.deepStrictEqual(nodesCrossed(moved), [], `${label}: no edge passes through a node`);
                const after = must(moved.scene.nodes.find(n => n.id === id), id);
                const dropped = positions.nodes[id];
                const at = relative(moved, after);
                if (at.x !== dropped.x || at.y !== dropped.y) {
                    // Only a node dropped onto another moves aside, to the nearest free place.
                    const origin = { x: after.box.x - at.x, y: after.box.y - at.y };
                    const wanted = { ...after.box, x: origin.x + dropped.x - 20, y: origin.y + dropped.y - 20, width: after.box.width + 40, height: after.box.height + 40 };
                    const siblings = moved.scene.nodes.filter(n => n.parentId === after.parentId && n.id !== id);
                    assert.ok(siblings.some(n => overlaps(wanted, n.box)), `${label}: the node is where it was dropped (${JSON.stringify(at)} ≠ ${JSON.stringify(dropped)})`);
                }
            }
        });
    }
});

suite('Diagram positions: placement', () => {
    test('no positions leave the automatic layout untouched', async () => {
        const a = await renderFixture('t11-connection');
        const b = await renderFixture('t11-connection', {}, { nodes: {} });
        assert.strictEqual(a.svg, b.svg);
    });

    test('positions saved from a layout reproduce it exactly', async () => {
        const automatic = await renderFixture('t09-part-graphical-compartment');
        const pinned = await renderFixture('t09-part-graphical-compartment', {}, snapshotPositions(automatic.layout));
        for (const node of automatic.scene.nodes) {
            assert.deepStrictEqual(pinned.scene.nodes.find(n => n.id === node.id)?.box, node.box, node.id);
        }
        for (const name of ['t25-general-view', 't15-control-nodes']) {
            const a = await renderFixture(name);
            const b = await renderFixture(name, {}, snapshotPositions(a.layout));
            assert.deepStrictEqual(b.layout.frame, a.layout.frame, `${name}: same frame`);
            assert.deepStrictEqual(b.scene.edges.map(e => e.points), a.scene.edges.map(e => e.points), `${name}: same routes`);
        }
    });

    test('a node without a position (new in the model) takes a free place, the pinned ones stay', async () => {
        const automatic = await renderFixture('t25-tree-view');
        const all = snapshotPositions(automatic.layout);
        const ids = Object.keys(all.nodes);
        const newcomer = ids[ids.length - 1];
        // Everything else is pinned, one node exactly where the newcomer would go.
        const nodes = { ...all.nodes };
        delete nodes[newcomer];
        const blocker = must(ids.find(id => id !== newcomer && !id.includes('.')), 'a top-level node');
        nodes[blocker] = all.nodes[newcomer];
        const r = await renderFixture('t25-tree-view', {}, { nodes });
        assertWellFormed(r, 'newcomer');
        const blockerNode = must(r.scene.nodes.find(n => n.id === blocker), blocker);
        assert.deepStrictEqual(relative(r, blockerNode), nodes[blocker], 'the pinned node keeps its position');
        const placed = must(r.scene.nodes.find(n => n.id === newcomer), newcomer);
        assert.ok(!overlaps(placed.box, blockerNode.box), 'the new node does not cover the pinned one');
    });

    test('a parent grows to hold a child dragged beyond its edge, and keeps its ports on its sides', async () => {
        const automatic = await renderFixture('t09-part-graphical-compartment');
        const child = must(allNodes(automatic.layout).find(({ parent }) => parent && !parent.node.lanes), 'a nested node');
        const parentNode = must(child.parent, 'its parent');
        const parentBefore = parentNode.box;
        const positions = snapshotPositions(automatic.layout, { [child.node.node.id]: { x: parentBefore.width, y: parentBefore.height } });
        const r = await renderFixture('t09-part-graphical-compartment', {}, positions);
        assertWellFormed(r, 'grown');
        const parent = must(r.scene.nodes.find(n => n.id === parentNode.node.id), parentNode.node.id);
        assert.ok(parent.box.width > parentBefore.width && parent.box.height > parentBefore.height, 'the parent grew');
        for (const port of r.scene.ports.filter(p => p.nodeId === parent.id)) {
            const c = { x: port.box.x + port.box.width / 2, y: port.box.y + port.box.height / 2 };
            const onSide = port.side === 'left' ? Math.abs(c.x - parent.box.x) < 1 : port.side === 'right' ? Math.abs(c.x - parent.box.x - parent.box.width) < 1
                : port.side === 'top' ? Math.abs(c.y - parent.box.y) < 1 : Math.abs(c.y - parent.box.y - parent.box.height) < 1;
            assert.ok(onSide, `${port.id} straddles the ${port.side} side`);
        }
    });

    test('a node dragged up into the name tab is kept below it', async () => {
        const automatic = await renderFixture('t11-connection');
        const id = automatic.layout.nodes[0].node.id;
        const r = await renderFixture('t11-connection', {}, snapshotPositions(automatic.layout, { [id]: { x: -500, y: -500 } }));
        assertWellFormed(r, 'clamped');
    });

    test('swimlanes stay side by side, edge to edge, when an action is dragged down its lane', async () => {
        const automatic = await renderFixture('t15-swimlanes');
        const leaf = must(allNodes(automatic.layout).find(({ parent }) => parent?.node.production === 'swimlane'), 'an action in a lane');
        const r = await renderFixture('t15-swimlanes', {}, snapshotPositions(automatic.layout, { [leaf.node.node.id]: { x: 0, y: 300 } }));
        assertWellFormed(r, 'lanes');
        const lanes = r.scene.nodes.filter(n => n.production === 'swimlane').sort((a, b) => a.box.x - b.box.x);
        assert.ok(lanes.length >= 2);
        for (let i = 1; i < lanes.length; i++) {
            assert.ok(Math.abs(lanes[i].box.x - (lanes[i - 1].box.x + lanes[i - 1].box.width)) < 0.5, 'lanes touch');
            assert.strictEqual(lanes[i].box.height, lanes[0].box.height, 'lanes are equally tall');
        }
    });

    test('rendering with positions is deterministic', async () => {
        const automatic = await renderFixture('t11-nested-connection');
        const id = automatic.layout.nodes[0].children[0]?.node.id ?? automatic.layout.nodes[0].node.id;
        const positions = snapshotPositions(automatic.layout, { [id]: { x: 120, y: 160 } });
        const a = await renderFixture('t11-nested-connection', {}, positions);
        const b = await renderFixture('t11-nested-connection', {}, positions);
        assert.strictEqual(a.svg, b.svg);
    });

    test('line jumps sit exactly at the crossings of the routes drawn', async () => {
        for (const name of ['t25-tree-view', 't11-nested-connection', 't15-control-nodes']) {
            const automatic = await renderFixture(name);
            const first = automatic.layout.nodes[0].node.id;
            const r = await renderFixture(name, {}, snapshotPositions(automatic.layout, { [first]: { x: 300, y: 260 } }));
            const expected = findLineJumps(r.layout.edges.map(e => e.points), 5);
            r.layout.edges.forEach((edge, i) => assert.deepStrictEqual(edge.jumps, expected[i], `${name}: ${edge.edge.id}`));
        }
    });
});

suite('Diagram orthogonal router', () => {
    const box = (x: number, y: number, width = 60, height = 40): Box => ({ x, y, width, height });

    test('goes around a node in the way, with right angles, ending on both ends', () => {
        const s = box(0, 100);
        const t = box(300, 100);
        const wall = box(130, 60, 40, 120);
        const route = routeOrthogonal({ box: s }, { box: t }, [wall, s, t], [], { margin: 18 });
        assert.strictEqual(routeCrossings(route.points, [wall, s, t]), 0, JSON.stringify(route.points));
        assert.ok(onBoundary(route.points[0], s) && onBoundary(route.points[route.points.length - 1], t));
        for (let i = 1; i < route.points.length; i++) {
            const a = route.points[i - 1];
            const b = route.points[i];
            assert.ok(a.x === b.x || a.y === b.y);
        }
    });

    test('a straight line when nothing is in the way', () => {
        const route = routeOrthogonal({ box: box(0, 0) }, { box: box(200, 0) }, [], [], { margin: 18 });
        assert.deepStrictEqual(route.points, [{ x: 60, y: 20 }, { x: 200, y: 20 }]);
    });

    test('leaves a port away from its node, or inwards to a nested part', () => {
        const port = box(93, 13, 14, 14); // on the right side of a node at x 0..100
        const out = routeOrthogonal({ box: port, port: { side: 'right', inward: false } }, { box: box(300, 0) }, [box(0, 0, 100, 60)], [], { margin: 18 });
        assert.strictEqual(out.points[0].x, 107);
        const inward = routeOrthogonal({ box: port, port: { side: 'right', inward: true } }, { box: box(20, 80, 40, 30) }, [], [], { margin: 18 });
        assert.strictEqual(inward.points[0].x, 93);
        assert.ok(inward.points[1].x < 93);
    });

    test('keeps apart from a route laid before it', () => {
        const s = box(0, 0);
        const t = box(300, 0);
        const first = routeOrthogonal({ box: s }, { box: t }, [], [], { margin: 18 }).points;
        const second = routeOrthogonal({ box: box(0, 0, 60, 80) }, { box: box(300, 0, 60, 80) }, [], [first], { margin: 18 }).points;
        assert.notDeepStrictEqual(second, first);
    });
});

suite('Diagram layout file', () => {
    const positions: ViewPositions = { nodes: { 'Vehicle.engine': { x: 40, y: 80 }, Vehicle: { x: 20, y: 30 } } };

    test('round-trips with sorted keys and one node per line', () => {
        const file = withViewPositions({ version: 1, views: {} }, 'auto:interconnection:Vehicle', positions);
        const text = serializeLayoutFile(file);
        assert.deepStrictEqual(parseLayoutFile(text), file);
        assert.ok(text.indexOf('"Vehicle"') < text.indexOf('"Vehicle.engine"'));
        assert.ok(text.includes('"Vehicle.engine": { "x": 40, "y": 80 }'));
    });

    test('malformed files and entries are ignored', () => {
        assert.deepStrictEqual(parseLayoutFile('not json'), { version: 1, views: {} });
        const parsed = parseLayoutFile(JSON.stringify({ views: { v: { nodes: { a: { x: 1, y: 2 }, b: { x: 'no' }, c: null } } } }));
        assert.deepStrictEqual(parsed, { version: 1, views: { v: { nodes: { a: { x: 1, y: 2 } } } } });
    });

    test('resetting a node forgets it and the nodes inside it; resetting a view removes it', () => {
        assert.deepStrictEqual(withoutNode(positions, 'Vehicle'), { nodes: {} });
        assert.deepStrictEqual(withoutNode(positions, 'Vehicle.engine'), { nodes: { Vehicle: { x: 20, y: 30 } } });
        const file = withViewPositions({ version: 1, views: {} }, 'v', positions);
        assert.deepStrictEqual(withViewPositions(file, 'v', undefined), { version: 1, views: {} });
    });
});
