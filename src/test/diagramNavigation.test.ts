/**
 * Navigating large models one level at a time, as with call behaviours in
 * SysML v1 tools (views/decomposition.ts): the decomposition mark, which
 * view a double-click opens, where a definition is used, and the
 * breadcrumb, and which diagram the live diagram shows for the element at
 * the cursor. Fixture: src/test/fixtures/navigation/call-behaviors.sysml.
 */

import * as assert from 'assert';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ModelIndex, type ModelElement } from '../diagram/model/modelIndex';
import { DEFAULT_METRICS } from '../diagram/layout/metrics';
import { FixedWidthMeasurer, lineText } from '../diagram/notation/text';
import { buildDiagramGraph, renderDiagram } from '../diagram/pipeline';
import { DEFAULT_NODE_OPTIONS } from '../diagram/views/common';
import { breadcrumb, definitionOf, drillTargets, hasDecomposition, liveViewFor, usagesOf } from '../diagram/views/decomposition';
import type { GraphNode } from '../diagram/views/graph';
import { automaticView, type ViewSpec } from '../diagram/views/viewSpec';

const ELK = require('elkjs/lib/elk.bundled.js');

const FIXTURE = join(__dirname, '..', '..', 'src', 'test', 'fixtures', 'navigation', 'call-behaviors.sysml.lsp.json');
const index = new ModelIndex(JSON.parse(readFileSync(FIXTURE, 'utf8')), [undefined]);

function el(qualifiedName: string): ModelElement {
    const found = [...index.all()].find(element => element.id === qualifiedName);
    assert.ok(found, `no element ${qualifiedName}`);
    return found;
}

function viewOf(qualifiedName: string): ViewSpec {
    const view = automaticView(index, el(qualifiedName));
    assert.ok(view, `no automatic view for ${qualifiedName}`);
    return view;
}

function nodes(qualifiedName: string): GraphNode[] {
    const all: GraphNode[] = [];
    const walk = (node: GraphNode): void => { all.push(node); node.children.forEach(walk); };
    buildDiagramGraph(index, viewOf(qualifiedName), DEFAULT_NODE_OPTIONS).nodes.forEach(walk);
    return all;
}

function node(view: string, element: string): GraphNode {
    const id = el(element).id;
    const found = nodes(view).filter(n => n.elementId === id);
    assert.strictEqual(found.length, 1, `${view}: nodes for ${element}`);
    return found[0];
}

const MARK = 'sysml-has-decomposition';

suite('Diagram navigation: call behaviours', () => {
    test('an action with subactions, own or inherited from its definition, has a decomposition', () => {
        assert.ok(hasDecomposition(index, el('CallTest::Brake')));
        assert.ok(hasDecomposition(index, el('CallTest::Drive::brake')), 'inherited from Brake');
        assert.ok(!hasDecomposition(index, el('CallTest::Steer')));
        assert.ok(!hasDecomposition(index, el('CallTest::Drive::steer')));
        assert.ok(!hasDecomposition(index, el('CallTest::Drive::accelerate')));
    });

    test('a usage is typed by its definition', () => {
        assert.strictEqual(definitionOf(index, el('CallTest::Drive::brake'))?.id, 'CallTest::Brake');
        assert.strictEqual(definitionOf(index, el('CallTest::Brake')), undefined, 'a definition has none');
        assert.strictEqual(definitionOf(index, el('CallTest::Drive::accelerate')), undefined);
    });

    test('double-click opens the definition when the usage only calls it', () => {
        const targets = drillTargets(index, el('CallTest::Drive::brake'));
        assert.strictEqual(targets.preferred?.id, viewOf('CallTest::Brake').id);
        assert.strictEqual(targets.usage?.id, viewOf('CallTest::Drive::brake').id);
        assert.strictEqual(targets.definition?.id, viewOf('CallTest::Brake').id);
    });

    test('double-click opens the usage when it adds subactions of its own', () => {
        const targets = drillTargets(index, el('CallTest::Drive::emergency'));
        assert.strictEqual(targets.preferred?.id, viewOf('CallTest::Drive::emergency').id);
        assert.strictEqual(targets.definition?.id, viewOf('CallTest::Brake').id, 'the definition is still offered');
    });

    test('a definition lists every usage that calls it', () => {
        assert.deepStrictEqual(usagesOf(index, el('CallTest::Brake')).map(u => u.id).sort(),
            ['CallTest::Drive::brake', 'CallTest::Drive::emergency', 'CallTest::Park::hold']);
        assert.deepStrictEqual(usagesOf(index, el('CallTest::Drive')), []);
    });

    test('the breadcrumb runs from the outermost owner to the element, each with its view', () => {
        const crumbs = breadcrumb(index, viewOf('CallTest::Drive::brake'));
        assert.deepStrictEqual(crumbs.map(c => c.label), ['CallTest', 'Drive', 'brake : Brake']);
        assert.strictEqual(crumbs[1].viewId, viewOf('CallTest::Drive').id);
        assert.strictEqual(crumbs[2].viewId, viewOf('CallTest::Drive::brake').id);
    });

    test('actions in an action flow carry the mark when they have a decomposition', () => {
        assert.ok(node('CallTest::Drive', 'CallTest::Drive::brake').classes.includes(MARK));
        assert.ok(node('CallTest::Drive', 'CallTest::Drive::emergency').classes.includes(MARK));
        assert.ok(!node('CallTest::Drive', 'CallTest::Drive::accelerate').classes.includes(MARK));
        assert.ok(!node('CallTest::Drive', 'CallTest::Drive::steer').classes.includes(MARK));
        assert.ok(!node('CallTest::Drive', 'CallTest::Drive').classes.includes(MARK), 'not the action whose flow is shown');
    });

    test('nodes tell the context menu where they can lead', () => {
        assert.deepStrictEqual(node('CallTest::Drive', 'CallTest::Drive::brake').navigation,
            { hasDefinition: true, hasView: true, isDefinition: false, showAs: false });
        assert.strictEqual(node('CallTest::Drive', 'CallTest::Drive::accelerate').navigation?.hasDefinition, false);
    });

    test('the mark is drawn inside the node, at its bottom right', async () => {
        const graph = buildDiagramGraph(index, viewOf('CallTest::Drive'), DEFAULT_NODE_OPTIONS);
        const result = await renderDiagram(graph, { elk: new ELK(), measurer: new FixedWidthMeasurer(12), metrics: DEFAULT_METRICS });
        const marks = result.svg.match(/class="sysml-decomposition-mark"/g) ?? [];
        assert.strictEqual(marks.length, 2, 'brake and emergency');
        const brake = result.scene.nodes.find(n => n.id === node('CallTest::Drive', 'CallTest::Drive::brake').id);
        assert.ok(brake);
        const path = new RegExp(`<g[^>]*data-id="${brake.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[\\s\\S]*?class="sysml-decomposition-mark" d="M([\\d.]+),([\\d.]+)`).exec(result.svg);
        assert.ok(path, 'mark in the brake group');
        const [x, y] = [Number(path[1]), Number(path[2])];
        assert.ok(x > brake.box.x + brake.box.width / 2 && x < brake.box.x + brake.box.width, `x ${x} in the right half`);
        assert.ok(y > brake.box.y + brake.box.height / 2 && y < brake.box.y + brake.box.height, `y ${y} in the bottom half`);
    });

    test('successions inside an action with parameters start and end on their actions', async () => {
        // ELK's port spacing on a node with children moved its edges, not its nodes (Brake has pedal and torque).
        for (const view of ['CallTest::Brake', 'CallTest::Drive::brake']) {
            const graph = buildDiagramGraph(index, viewOf(view), DEFAULT_NODE_OPTIONS);
            const { scene } = await renderDiagram(graph, { elk: new ELK(), measurer: new FixedWidthMeasurer(12), metrics: DEFAULT_METRICS });
            const box = (id: string) => scene.nodes.find(n => n.id === id)?.box;
            const onBorder = (p: { x: number; y: number }, b: { x: number; y: number; width: number; height: number }): boolean =>
                p.x >= b.x - 1.5 && p.x <= b.x + b.width + 1.5 && p.y >= b.y - 1.5 && p.y <= b.y + b.height + 1.5;
            const successions = scene.edges.filter(e => e.production.includes('succession'));
            assert.ok(successions.length >= 3, `${view}: successions drawn`);
            for (const edge of successions) {
                const [source, target] = [box(edge.source), box(edge.target)];
                assert.ok(source && target, edge.id);
                assert.ok(onBorder(edge.points[0], source), `${view}: ${edge.id} starts at its source`);
                assert.ok(onBorder(edge.points[edge.points.length - 1], target), `${view}: ${edge.id} ends at its target`);
            }
        }
    });

    test('inherited subactions are named as in the definition, not qualified', () => {
        const names = nodes('CallTest::Drive::brake').map(n => n.header.map(lineText).join(' | '));
        assert.ok(names.some(n => /(^|\| )sense$/.test(n)), names.join('\n'));
        assert.ok(!names.some(n => n.includes('CallTest::Brake::sense')), names.join('\n'));
    });
});

suite('Diagram navigation: the live diagram follows the cursor', () => {
    const live = (element: string): string | undefined => liveViewFor(index, el(element))?.id;

    test('inside an action with subactions of its own: its action flow', () => {
        assert.strictEqual(live('CallTest::Brake'), viewOf('CallTest::Brake').id);
        assert.strictEqual(live('CallTest::Brake::sense'), viewOf('CallTest::Brake').id, 'a subaction keeps the diagram around it');
        assert.strictEqual(live('CallTest::Drive::accelerate'), viewOf('CallTest::Drive').id);
    });

    test('on a call: the diagram of the action that calls, not the called behaviour', () => {
        assert.strictEqual(live('CallTest::Drive::brake'), viewOf('CallTest::Drive').id);
        assert.strictEqual(live('CallTest::Drive::steer'), viewOf('CallTest::Drive').id);
        assert.strictEqual(live('CallTest::Park::hold'), viewOf('CallTest::Park').id);
    });

    test('inside a usage that adds subactions: its own diagram', () => {
        assert.strictEqual(live('CallTest::Drive::emergency'), viewOf('CallTest::Drive::emergency').id);
        assert.strictEqual(live('CallTest::Drive::emergency::alarm'), viewOf('CallTest::Drive::emergency').id);
    });

    test('an element with nothing inside: the package around it', () => {
        assert.strictEqual(live('CallTest::Steer'), viewOf('CallTest').id);
        assert.strictEqual(live('CallTest'), viewOf('CallTest').id);
    });

    test('inside a view declaration: that view', () => {
        assert.strictEqual(live('Views::overview'), 'Views::overview');
        assert.strictEqual(liveViewFor(index, undefined), undefined);
    });
});
