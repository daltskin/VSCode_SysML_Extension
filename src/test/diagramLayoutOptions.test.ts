/**
 * Layout direction and spacing (`sysml.diagrams.layoutDirection`,
 * `sysml.diagrams.spacing`, the toolbar's direction list): what each changes,
 * and that a view's own direction, kept in its layout file, wins.
 */
import * as assert from 'assert';
import { parseLayoutFile, serializeLayoutFile, withDirection, withoutPlacements, withViewPositions, EMPTY_LAYOUT_FILE, hasPlacements } from '../diagram/layout/positions';
import { layoutDirectionOf, spacedMetrics } from '../diagram/pipeline';
import { DEFAULT_METRICS } from '../diagram/layout/metrics';
import { renderFixture } from './helpers/notationFixtures';

const aspect = (r: { scene: { width: number; height: number } }): number => r.scene.height / r.scene.width;

suite('Diagram layout options: direction and spacing', () => {
    test('a flow laid out top to bottom keeps its ports on the left and right', async () => {
        const right = await renderFixture('t15-accept-send-flow');
        const down = await renderFixture('t15-accept-send-flow', { direction: 'down' });
        assert.ok(down.scene.ports.length > 0);
        assert.ok(down.scene.ports.every(port => port.side === 'left' || port.side === 'right'), 'ports stay on the sides');
        assert.ok(aspect(down) > aspect(right), 'top to bottom is taller for its width');
    });

    test('an interconnection view can be laid out top to bottom', async () => {
        const auto = await renderFixture('t11-proxy-connection');
        const down = await renderFixture('t11-proxy-connection', { direction: 'down' });
        assert.ok(aspect(down) > aspect(auto));
    });

    test('a general view can be laid out left to right', async () => {
        const auto = await renderFixture('t04-subclassification');
        const right = await renderFixture('t04-subclassification', { direction: 'right' });
        assert.ok(aspect(right) < aspect(auto), 'left to right is wider for its height');
    });

    test("a view's own direction wins over the setting's", async () => {
        const setting = await renderFixture('t15-accept-send-flow', { direction: 'down' });
        const own = await renderFixture('t15-accept-send-flow', { direction: 'down' }, { nodes: {}, direction: 'right' });
        const plain = await renderFixture('t15-accept-send-flow', {}, { nodes: {} });
        assert.strictEqual(own.svg, plain.svg, 'the view\'s own direction is drawn');
        assert.notStrictEqual(own.svg, setting.svg);
        assert.strictEqual(layoutDirectionOf(setting.graph), 'down');
        assert.strictEqual(layoutDirectionOf(setting.graph, { nodes: {}, direction: 'right' }), 'right');
        assert.strictEqual(layoutDirectionOf((await renderFixture('t04-subclassification')).graph), 'auto');
    });

    test('compact spacing draws smaller than spacious, with nodes of the same size', async () => {
        const compact = await renderFixture('t04-subclassification', { spacing: 'compact' });
        const spacious = await renderFixture('t04-subclassification', { spacing: 'spacious' });
        assert.ok(compact.scene.width * compact.scene.height < spacious.scene.width * spacious.scene.height);
        assert.deepStrictEqual(compact.scene.nodes.map(n => [n.box.width, n.box.height]), spacious.scene.nodes.map(n => [n.box.width, n.box.height]));
        assert.strictEqual(spacedMetrics(DEFAULT_METRICS, 'normal'), DEFAULT_METRICS);
        assert.ok(spacedMetrics(DEFAULT_METRICS, 'compact').nodeSpacing < DEFAULT_METRICS.nodeSpacing);
    });

    test('the default direction and spacing leave the graph as it was', async () => {
        const plain = await renderFixture('t04-subclassification');
        const defaults = await renderFixture('t04-subclassification', { direction: 'auto', spacing: 'normal' });
        assert.strictEqual(defaults.graph.layoutHints, undefined);
        assert.strictEqual(defaults.svg, plain.svg);
    });
});

suite('Layout file: a view\'s direction', () => {
    test('is written and read back', () => {
        const file = withViewPositions(EMPTY_LAYOUT_FILE, 'v', { nodes: { a: { x: 1, y: 2 } }, direction: 'down' });
        const text = serializeLayoutFile(file);
        assert.match(text, /"direction": "down"/);
        assert.deepStrictEqual(parseLayoutFile(text).views.v, { nodes: { a: { x: 1, y: 2 } }, direction: 'down' });
        assert.deepStrictEqual(parseLayoutFile(serializeLayoutFile(withViewPositions(EMPTY_LAYOUT_FILE, 'v', { nodes: {}, direction: 'right' }))).views.v,
            { nodes: {}, direction: 'right' }, 'a view with only a direction is kept');
        assert.strictEqual(parseLayoutFile('{"views":{"v":{"nodes":{},"direction":"up"}}}').views.v, undefined, 'an unknown direction is ignored');
    });

    test('changing it lets go of what was placed by hand, but keeps what is hidden', () => {
        const before = { nodes: { a: { x: 1, y: 2 } }, edges: { e: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }, hidden: ['b'] };
        assert.deepStrictEqual(withDirection(before, 'down'), { nodes: {}, hidden: ['b'], direction: 'down' });
        assert.deepStrictEqual(withDirection(before, undefined), { nodes: {}, hidden: ['b'] });
    });

    test('resetting the layout keeps it', () => {
        assert.deepStrictEqual(withoutPlacements({ nodes: { a: { x: 1, y: 2 } }, hidden: ['b'], direction: 'right' }), { nodes: {}, direction: 'right' });
        assert.strictEqual(withoutPlacements({ nodes: { a: { x: 1, y: 2 } } }), undefined);
        assert.ok(!hasPlacements({ nodes: {}, direction: 'down', hidden: ['b'] }));
        assert.ok(hasPlacements({ nodes: { a: { x: 1, y: 2 } } }));
    });
});
