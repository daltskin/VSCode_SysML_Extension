/**
 * Fine-tuning a diagram by hand: resized nodes, ports placed on another side
 * or further along, moved labels, edges with segments dragged, and nodes or
 * edges hidden from a view. All are kept in the layout file (positions.ts)
 * and applied over the automatic layout (pinned.ts).
 */
import * as assert from 'assert';
import {
    alignBoxes, distributeBoxes, dragSegment, followEnds, isOrthogonal, isResizable, portPlacementAt, resizeBox, routeMidpoint,
} from '../diagram/layout/editing';
import type { Box, LaidOutDiagram, LaidOutNode, Point } from '../diagram/layout/layout';
import { applyEdit } from '../diagram/layout/layoutEdits';
import {
    labelKey, parseLayoutFile, serializeLayoutFile, snapshotPositions, withHidden, withoutNode, withViewPositions, type ViewPositions,
} from '../diagram/layout/positions';
import { allNodes, assertWellFormed, must, nodesCrossed } from './helpers/layoutChecks';
import { fixtureNames, renderFixture } from './helpers/notationFixtures';

const near = (a: number, b: number, what: string): void => assert.ok(Math.abs(a - b) <= 1, `${what}: ${a} ≠ ${b}`);

function laidNode(layout: LaidOutDiagram, suffix: string): LaidOutNode {
    return must(allNodes(layout).find(({ node }) => node.node.id === suffix || node.node.id.endsWith(`::${suffix}`) || node.node.id.endsWith(`.${suffix}`))?.node, suffix);
}

suite('Diagram editing: layout file version 2', () => {
    const positions: ViewPositions = {
        nodes: { A: { x: 10, y: 20, width: 140, height: 80 }, B: { x: 200, y: 20 } },
        ports: { 'A.p': { side: 'bottom', offset: 30 } },
        labels: { [labelKey.edge('e1', 0)]: { dx: 4, dy: -12 }, [labelKey.port('A.p')]: { dx: 16, dy: 2 } },
        edges: { e1: [{ x: 150, y: 60 }, { x: 175, y: 60 }, { x: 175, y: 40 }, { x: 200, y: 40 }] },
        hidden: ['C', 'e2'],
    };

    test('round-trips every section, one entry per line', () => {
        const file = withViewPositions({ version: 2, views: {} }, 'v', positions);
        const text = serializeLayoutFile(file);
        assert.deepStrictEqual(parseLayoutFile(text), file);
        assert.ok(text.includes('"A": { "x": 10, "y": 20, "width": 140, "height": 80 }'));
        assert.ok(text.includes('"A.p": { "side": "bottom", "offset": 30 }'));
        assert.ok(text.includes('"e1": [[150, 60], [175, 60], [175, 40], [200, 40]]'));
        assert.ok(text.includes('"hidden": ["C", "e2"]'));
        assert.doesNotThrow(() => JSON.parse(text));
    });

    test('reads layout files of version 1', () => {
        const v1 = '{ "version": 1, "views": { "v": { "nodes": { "A": { "x": 1, "y": 2 } } } } }';
        assert.deepStrictEqual(parseLayoutFile(v1), { version: 2, views: { v: { nodes: { A: { x: 1, y: 2 } } } } });
    });

    test('a view with only hidden elements is kept; showing them all again removes it', () => {
        const hidden = withHidden(undefined, ['C']);
        assert.deepStrictEqual(hidden, { nodes: {}, hidden: ['C'] });
        const file = withViewPositions({ version: 2, views: {} }, 'v', hidden);
        assert.ok(file.views.v);
        assert.deepStrictEqual(withViewPositions(file, 'v', withHidden(hidden, 'none')), { version: 2, views: {} });
    });

    test('resetting a node forgets its size, its ports and their labels', () => {
        const reset = withoutNode(positions, 'A');
        assert.deepStrictEqual(Object.keys(reset.nodes), ['B']);
        assert.strictEqual(reset.ports, undefined);
        assert.deepStrictEqual(Object.keys(reset.labels ?? {}), [labelKey.edge('e1', 0)]);
    });
});

suite('Diagram editing: geometry', () => {
    test('resizing keeps the content and snaps the moved sides', () => {
        const box = { x: 100, y: 100, width: 120, height: 60 };
        assert.deepStrictEqual(resizeBox(box, 'se', 33, 17, { width: 80, height: 40 }, 10), { x: 100, y: 100, width: 150, height: 80 });
        assert.deepStrictEqual(resizeBox(box, 'w', 100, 0, { width: 80, height: 40 }), { x: 140, y: 100, width: 80, height: 60 });
        assert.deepStrictEqual(resizeBox(box, 'n', 0, -24, { width: 80, height: 40 }, 10), { x: 100, y: 80, width: 120, height: 80 });
    });

    test('a port dragged near a side lands on it, clear of the corners', () => {
        const owner = { x: 0, y: 0, width: 100, height: 60 };
        assert.deepStrictEqual(portPlacementAt(owner, { x: 104, y: 33 }, 14), { side: 'right', offset: 33 });
        assert.deepStrictEqual(portPlacementAt(owner, { x: 4, y: 62 }, 14), { side: 'bottom', offset: 7 });
        assert.deepStrictEqual(portPlacementAt(owner, { x: 50, y: -5 }, 14, 10, ['left', 'right']).side, 'left');
    });

    test('dragging an inner segment moves it; an end segment turns out of its end', () => {
        const route: Point[] = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 40 }, { x: 100, y: 40 }];
        assert.deepStrictEqual(dragSegment(route, 1, 20), [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 40 }, { x: 100, y: 40 }]);
        const first = dragSegment(route, 0, -10);
        assert.deepStrictEqual(first[0], route[0]);
        assert.ok(isOrthogonal(first));
        assert.deepStrictEqual(first[first.length - 1], route[3]);
        const straight = dragSegment([{ x: 0, y: 0 }, { x: 90, y: 0 }], 0, 30);
        assert.deepStrictEqual(straight, [{ x: 0, y: 0 }, { x: 16, y: 0 }, { x: 16, y: 30 }, { x: 74, y: 30 }, { x: 74, y: 0 }, { x: 90, y: 0 }]);
    });

    test('a route follows its ends: moved along together, or end segments sliding', () => {
        const route: Point[] = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 40 }, { x: 100, y: 40 }];
        assert.deepStrictEqual(followEnds(route, { x: 5, y: 5 }, { x: 5, y: 5 }), route.map(p => ({ x: p.x + 5, y: p.y + 5 })));
        assert.deepStrictEqual(followEnds(route, { x: 0, y: 10 }, { x: 0, y: 0 }), [{ x: 0, y: 10 }, { x: 50, y: 10 }, { x: 50, y: 40 }, { x: 100, y: 40 }]);
        assert.strictEqual(followEnds([{ x: 0, y: 0 }, { x: 90, y: 0 }], { x: 0, y: 10 }, { x: 0, y: 0 }), undefined);
    });

    test('aligning lines boxes up on the first; distributing leaves equal gaps', () => {
        const boxes: Box[] = [{ x: 10, y: 0, width: 40, height: 20 }, { x: 80, y: 30, width: 60, height: 20 }, { x: 300, y: 60, width: 20, height: 20 }];
        assert.deepStrictEqual(alignBoxes(boxes, 'left').map(m => m.x), [0, -70, -290]);
        assert.deepStrictEqual(alignBoxes(boxes, 'middle').map(m => m.y), [0, -30, -60]);
        const moves = distributeBoxes(boxes, 'horizontal');
        const xs = boxes.map((b, i) => b.x + moves[i].x);
        assert.strictEqual(xs[1] - (xs[0] + 40), xs[2] - (xs[1] + 60));
        assert.deepStrictEqual(routeMidpoint([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]), { x: 100, y: 0 });
    });
});

suite('Diagram editing: applied over the automatic layout', () => {
    test('a resized node gets its size; ports on its right side stay on it; it cannot shrink below its content', async () => {
        const automatic = await renderFixture('t09-part-with-ports');
        const part = laidNode(automatic.layout, 'part1');
        const wanted = { ...part.box, width: part.box.width + 60, height: part.box.height + 40 };
        const positions = applyEdit(automatic.layout, undefined, { kind: 'resize', boxes: { [part.node.id]: wanted } });
        const resized = await renderFixture('t09-part-with-ports', {}, positions);
        const after = resized.node('part1').box;
        near(after.width, wanted.width, 'width');
        near(after.height, wanted.height, 'height');
        for (const port of resized.scene.ports.filter(p => p.side === 'right')) near(port.box.x + port.box.width / 2, after.x + after.width, `${port.id} on the right side`);
        assertWellFormed(resized, 'resized');

        const tiny = applyEdit(automatic.layout, undefined, { kind: 'resize', boxes: { [part.node.id]: { ...part.box, width: 10, height: 10 } } });
        const shrunk = (await renderFixture('t09-part-with-ports', {}, tiny)).node('part1').box;
        assert.ok(shrunk.width >= part.measure.width && shrunk.height >= part.measure.height, 'no smaller than its content');
    });

    test('a resized node keeps its size when another node is dragged', async () => {
        const automatic = await renderFixture('t11-connection');
        const part1 = laidNode(automatic.layout, 'part1');
        const sized = applyEdit(automatic.layout, undefined, { kind: 'resize', boxes: { [part1.node.id]: { ...part1.box, width: 200 } } });
        const first = await renderFixture('t11-connection', {}, sized);
        const part2 = laidNode(first.layout, 'part2');
        const moved = applyEdit(first.layout, sized, { kind: 'move', moves: { [part2.node.id]: { x: 0, y: 120 } } });
        assert.strictEqual(moved.nodes[part1.node.id].width, 200);
        near((await renderFixture('t11-connection', {}, moved)).node('part1').box.width, 200, 'width kept');
    });

    test('a port placed on another side straddles it there, with its name beside it and its edges on it', async () => {
        const automatic = await renderFixture('t09-part-with-ports');
        const port = automatic.port('p4');
        const positions = applyEdit(automatic.layout, undefined, { kind: 'port', portId: port.id, side: 'bottom', offset: 30 });
        const placed = await renderFixture('t09-part-with-ports', {}, positions);
        const part = placed.node('part1').box;
        const p4 = placed.port('p4');
        assert.strictEqual(p4.side, 'bottom');
        near(p4.box.y + p4.box.height / 2, part.y + part.height, 'across the bottom side');
        near(p4.box.x + p4.box.width / 2, part.x + 30, 'that far along');
        assert.ok(must(p4.labelBox, 'label').y >= part.y + part.height - 1, 'its name below the node');
        assertWellFormed(placed, 'port moved');
    });

    test('a moved edge label keeps its offset from the middle of its edge when a node moves', async () => {
        const automatic = await renderFixture('t11-connection');
        const label = must(automatic.layout.edges[0].labels[0], 'label');
        const key = labelKey.edge(automatic.layout.edges[0].edge.id, 0);
        const at = { x: label.box.x + 20, y: label.box.y + 40 };
        const positions = applyEdit(automatic.layout, undefined, { kind: 'label', key, at });
        const moved = await renderFixture('t11-connection', {}, positions);
        near(moved.layout.edges[0].labels[0].box.x, at.x, 'x');
        near(moved.layout.edges[0].labels[0].box.y, at.y, 'y');

        const part2 = laidNode(moved.layout, 'part2');
        const again = applyEdit(moved.layout, positions, { kind: 'move', moves: { [part2.node.id]: { x: 100, y: 0 } } });
        assert.deepStrictEqual(again.labels?.[key], positions.labels?.[key]);
        const after = await renderFixture('t11-connection', {}, again);
        const mid = routeMidpoint(after.layout.edges[0].points);
        const before = routeMidpoint(moved.layout.edges[0].points);
        near(after.layout.edges[0].labels[0].box.x - mid.x, at.x - before.x, 'offset kept');
    });

    test('an edge with a dragged segment keeps it, and follows its ends when they move', async () => {
        const automatic = await renderFixture('t15-control-nodes');
        // An edge with bends: fork1 → action1 runs down from the fork and then across.
        const edge = must(automatic.layout.edges.find(e => e.edge.id.endsWith('fork1->Fixture::context.action1')), 'edge');
        assert.ok(edge.points.length >= 4, 'the edge has bends');
        const route = dragSegment(edge.points, 1, -12);
        const positions = applyEdit(automatic.layout, undefined, { kind: 'route', edgeId: edge.edge.id, points: route });
        const placed = await renderFixture('t15-control-nodes', {}, positions);
        const drawn = must(placed.layout.edges.find(e => e.edge.id === edge.edge.id), 'drawn');
        assert.ok(drawn.pinned, 'drawn as placed');
        assert.deepStrictEqual(drawn.points.map(p => ({ x: Math.round(p.x), y: Math.round(p.y) })), route.map(p => ({ x: Math.round(p.x), y: Math.round(p.y) })));
        assertWellFormed(placed, 'segment dragged');

        const action1 = laidNode(placed.layout, 'action1');
        const followed = applyEdit(placed.layout, positions, { kind: 'move', moves: { [action1.node.id]: { x: 0, y: 20 } } });
        const after = await renderFixture('t15-control-nodes', {}, followed);
        assertWellFormed(after, 'end moved');
        assert.ok(after.layout.edges.find(e => e.edge.id === edge.edge.id)?.pinned, 'still drawn as placed');
    });

    test('a hidden node is left out with what is inside it and its edges; the rest closes up', async () => {
        const automatic = await renderFixture('t15-control-nodes');
        const positions = withHidden(snapshotPositions(automatic.layout), [laidNode(automatic.layout, 'action2').node.id]);
        const hidden = await renderFixture('t15-control-nodes', {}, positions);
        assert.ok(!hidden.scene.nodes.some(n => n.id.endsWith('action2')));
        assert.ok(!hidden.scene.edges.some(e => e.source.endsWith('action2') || e.target.endsWith('action2')));
        assertWellFormed(hidden, 'hidden');
        const shown = await renderFixture('t15-control-nodes', {}, withHidden(positions, 'none'));
        assert.ok(shown.scene.nodes.some(n => n.id.endsWith('action2')));
    });
});

suite('Diagram editing: every fixture stays well formed', () => {
    for (const name of fixtureNames()) {
        test(`${name}: nodes resized and ports moved to the opposite side`, async () => {
            const automatic = await renderFixture(name);
            let positions: ViewPositions | undefined;
            let layout = automatic.layout;
            const resizable = allNodes(layout).filter(({ node, parent }) => isResizable(node, parent)).slice(0, 4);
            for (const { node } of resizable) {
                const current = laidNode(layout, node.node.id);
                positions = applyEdit(layout, positions, { kind: 'resize', boxes: { [node.node.id]: { ...current.box, width: current.box.width + 40, height: current.box.height + 30 } } });
                layout = (await renderFixture(name, {}, positions)).layout;
            }
            const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const;
            for (const port of automatic.scene.ports.filter(p => !p.id.includes('#')).slice(0, 3)) {
                const laid = allNodes(layout).flatMap(({ node }) => node.ports.map(p => ({ p, node }))).find(({ p }) => p.port.id === port.id);
                if (!laid || laid.p.ports.length) continue;
                positions = applyEdit(layout, positions, { kind: 'port', portId: port.id, side: opposite[laid.p.side], offset: 20 });
                layout = (await renderFixture(name, {}, positions)).layout;
            }
            const final = await renderFixture(name, {}, positions);
            assertWellFormed(final, name);
            assert.deepStrictEqual(nodesCrossed(final), [], `${name}: no edge passes through a node`);
        });
    }
});
