/**
 * Layout and rendering properties of the document renderer that hold for
 * every notation fixture: no overlapping nodes, edges that start and end on
 * their nodes, deterministic output, and SVG that leaves appearance to CSS.
 */
import * as assert from 'assert';
import { readFileSync } from 'fs';
import { join } from 'path';
import { CATALOGUE, NOT_RENDERED } from '../diagram/notation/catalogue';
import { findLineJumps, routePath } from '../diagram/layout/lineJumps';
import { metricsFromProperties, DEFAULT_METRICS } from '../diagram/layout/metrics';
import type { Box, Point } from '../diagram/layout/layout';
import { ModelIndex } from '../diagram/model/modelIndex';
import { semanticClasses } from '../diagram/views/common';
import { LAYOUT_DIRECTIONS } from '../diagram/views/graph';
import { fixtureNames, loadFixture, renderFixture } from './helpers/notationFixtures';

const RANGE = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

const overlaps = (a: Box, b: Box): boolean =>
    a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;

const onBoundary = (p: Point, b: Box, tolerance = 1.5): boolean => {
    const inX = p.x >= b.x - tolerance && p.x <= b.x + b.width + tolerance;
    const inY = p.y >= b.y - tolerance && p.y <= b.y + b.height + tolerance;
    const nearVertical = Math.abs(p.x - b.x) <= tolerance || Math.abs(p.x - b.x - b.width) <= tolerance;
    const nearHorizontal = Math.abs(p.y - b.y) <= tolerance || Math.abs(p.y - b.y - b.height) <= tolerance;
    return inX && inY && (nearVertical || nearHorizontal);
};

suite('Diagram layout: properties over all notation fixtures', () => {
    // Every direction a view can be laid out in (sysml.diagrams.layoutDirection, the toolbar).
    // And top to bottom with wrapping and packing (sysml.diagrams.wrapLongFlows, packUnconnected).
    const variants = [...LAYOUT_DIRECTIONS.map(direction => ({ label: direction === 'auto' ? '' : ` (${direction})`, options: direction === 'auto' ? {} : { direction } })),
        { label: ' (down, wrapped, packed)', options: { direction: 'down' as const, wrap: true, pack: true } }];
    for (const name of fixtureNames()) for (const { label, options } of variants) {
        test(`${name}${label}: layout is well-formed`, async () => {
            const r = await renderFixture(name, options);
            const nodes = r.scene.nodes;
            for (let i = 0; i < nodes.length; i++) {
                for (let j = i + 1; j < nodes.length; j++) {
                    if (nodes[i].parentId !== nodes[j].parentId) continue;
                    assert.ok(!overlaps(nodes[i].box, nodes[j].box), `${nodes[i].id} overlaps ${nodes[j].id}`);
                }
            }
            const frame = r.layout.frame;
            for (const node of nodes.filter(n => !n.parentId)) {
                for (const [label, part] of [['name tab', frame.tab], ['top-right info', frame.infoTopRight], ['bottom-right info', frame.infoBottomRight]] as const) {
                    if (part) assert.ok(!overlaps(node.box, part.box), `${node.id} overlaps the frame's ${label}`);
                }
                const inside = node.box.x >= frame.box.x && node.box.y >= frame.box.y
                    && node.box.x + node.box.width <= frame.box.x + frame.box.width
                    && node.box.y + node.box.height <= frame.box.y + frame.box.height;
                assert.ok(inside, `${node.id} lies inside the view frame`);
            }
            for (const node of nodes.filter(n => n.parentId)) {
                const parent = nodes.find(n => n.id === node.parentId);
                assert.ok(parent, `${node.id} has its parent drawn`);
                const inside = node.box.x >= parent.box.x && node.box.x + node.box.width <= parent.box.x + parent.box.width
                    && node.box.y >= parent.box.y && node.box.y + node.box.height <= parent.box.y + parent.box.height;
                assert.ok(inside, `${node.id} lies inside ${parent.id}`);
            }
            const boxOf = (id: string): Box | undefined =>
                nodes.find(n => n.id === id)?.box ?? r.scene.ports.find(p => p.id === id)?.box;
            for (const edge of r.scene.edges) {
                assert.ok(edge.points.length >= 2, `${edge.id} is routed`);
                const source = boxOf(edge.source);
                const target = boxOf(edge.target);
                assert.ok(source && target);
                assert.ok(onBoundary(edge.points[0], source), `${edge.id} starts on ${edge.source}`);
                assert.ok(onBoundary(edge.points[edge.points.length - 1], target), `${edge.id} ends on ${edge.target}`);
                for (let k = 1; k < edge.points.length; k++) {
                    const a = edge.points[k - 1];
                    const b = edge.points[k];
                    assert.ok(Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5, `${edge.id} is orthogonal`);
                }
                // An arrowhead sits on a straight run at least as long as itself, not on a bend.
                if (edge.targetMarker !== 'none' && edge.points.length > 2) {
                    const [a, b] = edge.points.slice(-2);
                    assert.ok(Math.hypot(b.x - a.x, b.y - a.y) >= 16, `${edge.id}: the segment into its arrowhead is ${Math.round(Math.hypot(b.x - a.x, b.y - a.y))} px`);
                }
            }
        });
    }

    test('rendering is deterministic', async () => {
        const first = await renderFixture('t04-redefinition');
        const second = await renderFixture('t04-redefinition');
        assert.strictEqual(first.svg, second.svg);
    });

    test('every fixture names its specification row', () => {
        for (const name of fixtureNames()) {
            assert.ok(loadFixture(name).rows.length > 0, `${name} has a "// spec: Table N | row | p. N" header (p. ? when not looked up)`);
        }
    });
});

suite('Diagram SVG: notation in SVG, appearance in CSS', () => {
    test('no colours or fonts are written into the SVG', async () => {
        const { svg } = await renderFixture('t04-subclassification');
        assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(svg), 'no hex colours');
        assert.ok(!/\b(fill|stroke|font-family|font-size|font-weight)="/.test(svg), 'no presentation attributes for appearance');
        assert.ok(!/style="/.test(svg), 'no inline styles');
    });

    test('elements carry semantic classes and their BNF production', async () => {
        const { svg } = await renderFixture('t04-membership-reference');
        assert.match(svg, /class="sysml-node sysml-part-ref sysml-category-structure sysml-usage sysml-kind-part sysml-ref"/);
        assert.match(svg, /data-production="noncomposite-feature-membership"/);
        assert.match(svg, /class="sysml-marker sysml-marker--diamond-hollow sysml-marker--hollow"/);
        assert.match(svg, /<g class="sysml-frame" data-view="[^"]+" data-production="framed-view">/);
    });

    test('dashing is notation and is written into the SVG', async () => {
        const { svg } = await renderFixture('t04-membership-reference');
        assert.match(svg, /class="sysml-node-shape"[^>]*stroke-dasharray=/, 'a reference usage outline is dashed');
    });

    test('keywords in compartment rows are marked for bold', async () => {
        const { svg } = await renderFixture('t09-parts-compartment');
        assert.match(svg, /<tspan class="sysml-text-kw">ordered<\/tspan>/);
    });

    test('metadata annotations become classes for stylesheet rules', () => {
        const index = new ModelIndex({
            version: 1,
            elements: [{
                type: 'part', name: 'pump', range: RANGE, children: [], relationships: [],
                attributes: { metadataAnnotations: 'Safety, Security' },
            }],
        });
        const classes = semanticClasses(index.require('pump'));
        assert.ok(classes.includes('sysml-meta-Safety'));
        assert.ok(classes.includes('sysml-meta-Security'));
    });

    test('the built-in themes style every class the renderer emits', () => {
        const base = readFileSync(join(__dirname, '..', '..', 'media', 'diagram-v2', 'themes', 'base.css'), 'utf8');
        for (const cls of ['sysml-node-shape', 'sysml-edge-line', 'sysml-marker--hollow', 'sysml-marker--filled',
            'sysml-marker--open', 'sysml-frame-tab', 'sysml-compartment-separator', 'sysml-text-kw', 'sysml-port-shape']) {
            assert.ok(base.includes(`.${cls}`), `base.css styles .${cls}`);
        }
    });
});

suite('Diagram notation catalogue', () => {
    test('every BNF production in scope is rendered or explicitly not rendered', () => {
        const doc = JSON.parse(readFileSync(join(__dirname, '..', '..', 'src', 'diagram', 'notation', 'productions.json'), 'utf8')) as {
            clauses: Record<string, { productions: string[] }>;
        };
        const missing: string[] = [];
        for (const [clause, { productions }] of Object.entries(doc.clauses)) {
            for (const production of productions) {
                if (!(production in CATALOGUE) && !(production in NOT_RENDERED)) missing.push(`${clause} ${production}`);
            }
        }
        assert.deepStrictEqual(missing, []);
    });
});

suite('Diagram line jumps (8.2.3.1)', () => {
    test('a horizontal segment jumps over a vertical one where they cross', () => {
        const horizontal = [{ x: 0, y: 50 }, { x: 100, y: 50 }];
        const vertical = [{ x: 40, y: 0 }, { x: 40, y: 100 }];
        const jumps = findLineJumps([horizontal, vertical], 5);
        assert.deepStrictEqual(jumps[0], [{ x: 40, y: 50, segment: 0 }]);
        assert.deepStrictEqual(jumps[1], []);
        assert.match(routePath(horizontal, jumps[0], 5), /^M0,50 L35,50 A5,5 0 0 1 45,50 L100,50$/);
    });

    test('touching ends and shared bends are not crossings', () => {
        const a = [{ x: 0, y: 50 }, { x: 40, y: 50 }];
        const b = [{ x: 40, y: 0 }, { x: 40, y: 100 }];
        assert.deepStrictEqual(findLineJumps([a, b], 5), [[], []]);
    });
});

suite('Diagram metrics from CSS custom properties', () => {
    test('overrides apply and invalid values are ignored', () => {
        const values: Record<string, string> = { '--sysml-node-spacing': '64px', '--sysml-port-size': 'large' };
        const metrics = metricsFromProperties(property => values[property] ?? '');
        assert.strictEqual(metrics.nodeSpacing, 64);
        assert.strictEqual(metrics.portSize, DEFAULT_METRICS.portSize);
    });
});
