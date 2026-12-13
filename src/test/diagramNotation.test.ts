/**
 * Notation conformance: one test per row of the SysML v2 specification's
 * representative-notation tables (Part 1, clause 7) that the document renderer
 * draws. Each fixture holds the row's textual notation; the assertions encode
 * the row's graphical notation as the scene must draw it.
 */
import * as assert from 'assert';
import type { Box } from '../diagram/layout/layout';
import type { SceneNodeInfo, ScenePortInfo } from '../diagram/notation/scene';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ModelIndex } from '../diagram/model/modelIndex';
import { lineText } from '../diagram/notation/text';
import { buildDiagramGraph } from '../diagram/pipeline';
import { DEFAULT_NODE_OPTIONS } from '../diagram/views/common';
import { declaredViews } from '../diagram/views/viewSpec';
import { compartment, FIXTURE_DIR, keywords, renderFixture, texts } from './helpers/notationFixtures';

suite('Diagram notation conformance: Table 4 (Definition and Usage)', () => {
    test('Name Compartment - Definition (without and with short name), p. 34', async () => {
        const r = await renderFixture('t04-name-definition');
        const def1 = r.node('PartDef1');
        assert.strictEqual(def1.production, 'part-def');
        assert.strictEqual(def1.corner, 'square', 'a definition has square corners');
        assert.strictEqual(def1.dashed, false);
        assert.deepStrictEqual(texts(def1.header), ['«part def»', 'PartDef1']);
        assert.deepStrictEqual(texts(r.node('PartDef2').header), ['«part def»', '<PD2> PartDef2']);
    });

    test('Name Compartment - Definition (specialization), p. 34', async () => {
        const r = await renderFixture('t04-name-definition-specialized');
        const def1 = r.node('PartDef1');
        assert.deepStrictEqual(texts(def1.header), ['«part def»', 'PartDef1 :> PartDef0', '«alias» P::PartDefAlias1, Q::PartDefAlias2']);
        assert.deepStrictEqual(keywords(def1.header[1]), [':>']);
        assert.deepStrictEqual(keywords(def1.header[2]), ['«alias»']);
    });

    test('Name Compartment - Definition (qualified name), p. 34', async () => {
        const r = await renderFixture('t04-name-definition-qualified');
        assert.deepStrictEqual(texts(r.node('PartDef3').header), ['«part def»', 'Package1::Package2::PartDef3']);
    });

    test('Name Compartment - Definition (abstract), p. 34', async () => {
        const r = await renderFixture('t04-name-definition-abstract');
        assert.deepStrictEqual(texts(r.node('PartDef1').header), ['«abstract part def»', 'PartDef1']);
    });

    test('Name Compartment - Definition (variation), p. 34', async () => {
        const r = await renderFixture('t04-name-definition-variation');
        assert.deepStrictEqual(texts(r.node('PartDef1').header), ['«variation part def»', 'PartDef1']);
    });

    test('Name Compartment - Usage (without and with short name), p. 35', async () => {
        const r = await renderFixture('t04-name-usage');
        const part1 = r.node('part1');
        assert.strictEqual(part1.production, 'part');
        assert.strictEqual(part1.corner, 'rounded', 'a usage has rounded corners');
        assert.deepStrictEqual(texts(part1.header), ['«part»', 'part1 : PartDef1']);
        assert.deepStrictEqual(texts(r.node('part2').header), ['«part»', '<\'p#2\'> part2 : PartDef2']);
    });

    test('Name Compartment - Usage (abstract), p. 35', async () => {
        const r = await renderFixture('t04-name-usage-abstract');
        assert.deepStrictEqual(texts(r.node('part1').header), ['«abstract part»', 'part1 : PartDef1']);
    });

    test('Name Compartment - Usage (variation) and (variant), p. 35', async () => {
        const r = await renderFixture('t04-name-usage-variation');
        assert.deepStrictEqual(texts(r.node('part1').header), ['«variation part»', 'part1 : PartDef1']);
        assert.deepStrictEqual(texts(r.node('part1a').header), ['«variant part»', 'part1a : PartDef1']);
    });

    test('Name Compartment - Subsetted Usage, p. 35', async () => {
        const r = await renderFixture('t04-name-usage-subsetted');
        const node = r.node('part1S');
        assert.deepStrictEqual(texts(node.header), ['«part»', 'part1S : PartDef1S [2]', 'subsets part1']);
        assert.deepStrictEqual(keywords(node.header[2]), ['subsets']);
    });

    test('Name Compartment - Redefined Usage (with binding), p. 35', async () => {
        const r = await renderFixture('t04-name-usage-redefined');
        const node = r.node('part1R');
        assert.deepStrictEqual(texts(node.header), ['«part»', 'part1R : PartDef1R [1]', 'redefines part1 = part2']);
        assert.deepStrictEqual(keywords(node.header[2]), ['redefines', '=']);
    });

    test('Subclassification, p. 36', async () => {
        const r = await renderFixture('t04-subclassification');
        const edge = r.edge('subclassification', 'Part2S', 'Part2');
        assert.strictEqual(edge.line, 'solid');
        assert.strictEqual(edge.targetMarker, 'triangle-hollow', 'hollow triangle at the general definition');
        assert.strictEqual(edge.sourceMarker, 'none');
        const part2S = r.node('Part2S');
        assert.deepStrictEqual(part2S.compartments.map(c => c.title), ['attributes', 'perform actions', 'items']);
        assert.deepStrictEqual(compartment(part2S, 'attributes'), ['^attribute1 : Attribute1', 'attribute2 : Attribute2']);
        assert.deepStrictEqual(compartment(part2S, 'perform actions'), ['^action1 : Action1']);
        assert.deepStrictEqual(compartment(part2S, 'items'), ['item1 : Item1 [0..*]']);
        assert.ok(r.node('Part2').box.y + r.node('Part2').box.height <= part2S.box.y, 'the general definition is placed above');
    });

    test('Part defined by Part Definition, p. 36', async () => {
        const r = await renderFixture('t04-defined-by');
        const edge = r.edge('definition', 'part1', 'Part1');
        assert.strictEqual(edge.targetMarker, 'triangle-hollow-dots2', 'feature typing: hollow triangle with two dots');
        const part1 = r.node('part1');
        assert.deepStrictEqual(part1.compartments.map(c => c.title), ['attributes', 'perform actions', 'parts']);
        assert.deepStrictEqual(compartment(part1, 'attributes'), ['^attribute1 : Attribute1', 'attribute2 : Attribute2']);
        assert.deepStrictEqual(compartment(part1, 'perform actions'), ['^action1 : Action1']);
        assert.deepStrictEqual(compartment(part1, 'parts'), ['part2 : Part2 [0..*]']);
    });

    test('Subsetting, p. 37', async () => {
        const r = await renderFixture('t04-subsetting');
        assert.strictEqual(r.edge('subsetting', 'part1S', 'part1').targetMarker, 'triangle-hollow');
        const part1S = r.node('part1S');
        assert.deepStrictEqual(texts(part1S.header), ['«part»', 'part1S'], 'a subsetting drawn as an edge is not repeated as text');
        assert.deepStrictEqual(compartment(part1S, 'attributes'), ['^attribute2 : Attribute2', 'attribute3 : Attribute3']);
        assert.deepStrictEqual(compartment(part1S, 'parts'), ['^part2 : Part2 [0..*]', 'part3 : Part3 [0..*]']);
    });

    test('Redefinition, p. 37', async () => {
        const r = await renderFixture('t04-redefinition');
        assert.strictEqual(r.edge('redefinition', 'part2R', 'part2').targetMarker, 'triangle-hollow-bar');
        assert.strictEqual(r.edge('subsetting', 'part1S', 'part1').targetMarker, 'triangle-hollow');
        assert.strictEqual(r.edge('composite-feature-membership', 'part1', 'part2').sourceMarker, 'diamond-filled');
        assert.strictEqual(r.edge('composite-feature-membership', 'part1S', 'part2R').sourceMarker, 'diamond-filled');
        assert.deepStrictEqual(texts(r.node('part1S').header), ['«part»', 'part1S : Part1S [1]']);
        assert.deepStrictEqual(texts(r.node('part2R').header), ['«part»', 'part2R : Part2R']);
    });

    test('Feature Membership (isComposite=true), owned by a definition, p. 38', async () => {
        const r = await renderFixture('t04-membership-composite-definition');
        const edge = r.edge('composite-feature-membership', 'PartDef1', 'part2');
        assert.strictEqual(edge.sourceMarker, 'diamond-filled', 'filled diamond at the owner');
        assert.strictEqual(edge.targetMarker, 'none');
        assert.deepStrictEqual(r.node('PartDef1').compartments, [], 'a member drawn as a node is not repeated in a compartment');
    });

    test('Feature Membership (isComposite=true), owned by a usage, p. 38', async () => {
        const r = await renderFixture('t04-membership-composite-usage');
        assert.strictEqual(r.edge('composite-feature-membership', 'part1', 'part2').sourceMarker, 'diamond-filled');
        assert.deepStrictEqual(texts(r.node('part2').header), ['«part»', 'part2 : Part2 [0..*]']);
    });

    test('Feature Membership (isComposite=false), p. 38', async () => {
        const r = await renderFixture('t04-membership-reference');
        assert.strictEqual(r.edge('noncomposite-feature-membership', 'part1', 'part2').sourceMarker, 'diamond-hollow');
        const part2 = r.node('part2');
        assert.strictEqual(part2.production, 'part-ref');
        assert.strictEqual(part2.dashed, true, 'a reference usage has a dashed outline');
        assert.deepStrictEqual(texts(part2.header), ['«ref part»', 'part2 : Part2 [0..*]']);
    });

    test('Variants Compartment, p. 39', async () => {
        const r = await renderFixture('t04-variants-compartment');
        const choice = r.node('itemChoice');
        assert.deepStrictEqual(texts(choice.header), ['«variation item»', 'itemChoice : ItemDef']);
        assert.deepStrictEqual(compartment(choice, 'variants'), ['part1', 'item1']);
    });

    test('Variant Parts Compartment, p. 39', async () => {
        const r = await renderFixture('t04-variant-parts-compartment');
        const choice = r.node('partChoice');
        assert.deepStrictEqual(texts(choice.header), ['«variation part»', 'partChoice : PartDef']);
        assert.deepStrictEqual(compartment(choice, 'variant parts'), ['part1 : PartDef1', 'part2 : PartDef2']);
    });

    test('Variant Membership, p. 38', async () => {
        const r = await renderFixture('t04-variant-membership');
        assert.deepStrictEqual(texts(r.node('part1').header), ['«variation part»', 'part1 : Part1']);
        assert.deepStrictEqual(texts(r.node('part1a').header), ['«variant part»', 'part1a : Part1a']);
        assert.deepStrictEqual(texts(r.node('part1b').header), ['«variant part»', 'part1b : Part1b']);
        r.edge('composite-feature-membership', 'part1', 'part1a');
        r.edge('composite-feature-membership', 'part1', 'part1b');
    });
});

/** The port straddles its node's boundary on its side (±1 px). */
function assertOnBoundary(port: ScenePortInfo, node: SceneNodeInfo): void {
    const cx = port.box.x + port.box.width / 2;
    const cy = port.box.y + port.box.height / 2;
    const edge = port.side === 'left' ? node.box.x : port.side === 'right' ? node.box.x + node.box.width
        : port.side === 'top' ? node.box.y : node.box.y + node.box.height;
    const across = port.side === 'left' || port.side === 'right' ? cx : cy;
    assert.ok(Math.abs(across - edge) <= 1, `${port.id} straddles the ${port.side} boundary of ${node.id} (${across} vs ${edge})`);
}

function inside(box: Box, outer: Box): boolean {
    return box.x >= outer.x - 0.5 && box.y >= outer.y - 0.5
        && box.x + box.width <= outer.x + outer.width + 0.5 && box.y + box.height <= outer.y + outer.height + 0.5;
}

suite('Diagram notation conformance: Table 9 (Parts)', () => {
    test('Part with Ports, p. 59', async () => {
        const r = await renderFixture('t09-part-with-ports');
        const part1 = r.node('part1');
        const p0 = r.port('p0');
        assert.strictEqual(p0.side, 'left', 'the port with nested ports takes the room of three and goes left');
        assert.strictEqual(p0.label, 'p0 : PortDef0');
        assert.ok(p0.box.height > p0.box.width, 'a port with nested ports is drawn as a bar along the boundary');
        assertOnBoundary(p0, part1);
        for (const name of ['p1', 'p2', 'p3']) {
            const nested = r.port(name);
            assert.strictEqual(nested.side, 'left');
            const centre = nested.box.x + nested.box.width / 2;
            assert.ok(Math.abs(centre - p0.box.x) <= 1, `${name} sits on the bar's outer edge`);
            assert.ok(nested.box.y >= p0.box.y && nested.box.y + nested.box.height <= p0.box.y + p0.box.height, `${name} lies along the bar`);
            assert.ok(nested.labelBox && nested.labelBox.x + nested.labelBox.width <= nested.box.x, `${name}'s label is outside, to its left`);
        }
        assert.deepStrictEqual(['p1', 'p2', 'p3'].map(name => r.port(name).box.y).every((y, i, all) => i === 0 || y > all[i - 1]), true, 'nested ports keep their order');
        for (const name of ['p4', 'p5']) {
            const port = r.port(name);
            assert.strictEqual(port.side, 'right');
            assert.strictEqual(port.production, 'port-r');
            assertOnBoundary(port, part1);
            assert.ok(port.labelBox && port.labelBox.x >= port.box.x + port.box.width, `${name}'s label is outside a node without a graphical compartment`);
        }
        assert.deepStrictEqual(r.port('p4').label, 'p4 : PortDef4');
    });


    test('Part Definition, p. 58', async () => {
        const r = await renderFixture('t09-part-definition');
        const node = r.node('PartDef1');
        assert.strictEqual(node.corner, 'square');
        assert.deepStrictEqual(texts(node.header), ['«part def»', 'PartDef1']);
    });

    test('Part, p. 59', async () => {
        const r = await renderFixture('t09-part');
        const node = r.node('part1');
        assert.strictEqual(node.corner, 'rounded');
        assert.deepStrictEqual(texts(node.header), ['«part»', 'part1 : PartDef1']);
    });

    test('Parts Compartment, p. 60', async () => {
        const r = await renderFixture('t09-parts-compartment');
        const node = r.node('Container');
        const parts = node.compartments.find(c => c.title === 'parts');
        assert.ok(parts);
        assert.deepStrictEqual(texts(parts.rows), [
            '^part2 : PartDef2',
            '^part8',
            'part1 : PartDef1 [1..*] ordered nonunique',
            'part3R : PartDef3R redefines part3',
            'ref part9 : PartDef9',
            'part10',
        ]);
        assert.deepStrictEqual(keywords(parts.rows[2]), ['ordered', 'nonunique']);
        assert.deepStrictEqual(keywords(parts.rows[3]), ['redefines']);
        assert.deepStrictEqual(keywords(parts.rows[4]), ['ref']);
        assert.strictEqual(parts.rows[0].segments[0].text, '^', 'inherited usage prefix');
    });

    test('Part with Graphical Compartment showing a standard interconnection view of part1, p. 59', async () => {
        const r = await renderFixture('t09-part-graphical-compartment');
        assert.strictEqual(r.graph.layout, 'interconnection');
        const part1 = r.node('part1');
        const part2 = r.node('part2');
        const part3 = r.node('part3');
        assert.deepStrictEqual(texts(part1.header), ['«part»', 'part1 : Part1']);
        assert.deepStrictEqual(texts(part2.header), ['«part»', 'part2 : Part2']);
        assert.strictEqual(part2.parentId, part1.id, 'part2 is drawn in part1\'s graphical compartment');
        assert.strictEqual(part3.parentId, part1.id);
        assert.deepStrictEqual(part1.compartments, []);
        assert.ok(part2.box.x + part2.box.width < part3.box.x, 'part2 is left of part3, as the connections run');
        const sides: Record<string, [string, SceneNodeInfo]> = {
            p1: ['left', part1], p6: ['right', part1], p2: ['left', part2], p3: ['right', part2], p4: ['left', part3], p5: ['right', part3],
        };
        for (const [name, [side, node]] of Object.entries(sides)) {
            const port = r.port(name);
            assert.strictEqual(port.side, side, `${name} on the ${side}`);
            assert.strictEqual(port.nodeId, node.id);
            assertOnBoundary(port, node);
            assert.ok(port.labelBox && inside(port.labelBox, node.box), `${name}'s label is inside ${node.id}`);
            assert.ok(port.labelBox && port.labelBox.y >= port.box.y + port.box.height, `${name}'s label is below the port`);
        }
        assert.strictEqual(r.port('p2').label, 'p2 : P2Def', 'a port inherited from the definition is shown without ^');
        assert.deepStrictEqual(r.edge('binding-connection', 'p1', 'p2').labels, ['=']);
        assert.deepStrictEqual(r.edge('binding-connection', 'p5', 'p6').labels, ['=']);
        const connection = r.edge('connection-graphical', 'p3', 'p4');
        assert.strictEqual(connection.sourceMarker, 'none');
        assert.strictEqual(connection.targetMarker, 'none');
        assert.deepStrictEqual(connection.labels, [], 'an anonymous connection has no label');
    });

    test('Part performs an action it owns and a reference-subsetted action declared elsewhere, p. 59', async () => {
        const r = await renderFixture('t09-perform-action');
        const perform = r.edge('perform-edge', 'part0', 'action2');
        assert.strictEqual(perform.targetMarker, 'arrow-open');
        assert.deepStrictEqual(perform.labels, ['«perform»']);
        r.edge('composite-feature-membership', 'part0', 'action1');
        assert.deepStrictEqual(texts(r.node('action1').header), ['«perform action»', 'action1']);
        assert.deepStrictEqual(texts(r.node('action2').header), ['«action»', 'action2']);
        assert.deepStrictEqual(r.node('part0').compartments, [], 'performed actions drawn in the view are not listed again');
    });

    test('Part performs an action that reference-subsets another, differently-named action, p. 60', async () => {
        const r = await renderFixture('t09-perform-references');
        assert.strictEqual(r.edge('reference-subsetting', 'action1', 'action3').targetMarker, 'triangle-hollow-dots4');
        assert.deepStrictEqual(texts(r.node('action3').header), ['«action»', 'action3 : Action3']);
    });
});

suite('Diagram notation conformance: Table 10 (Ports)', () => {
    test('Ports Compartment, p. 62', async () => {
        const r = await renderFixture('t10-ports-compartment');
        const node = r.node('Container');
        assert.deepStrictEqual(compartment(node, 'ports'), [
            '^port2 : PortDef2',
            'port1 : PortDef1 [1..*] ordered nonunique',
            'port3R : PortDef3R redefines port3',
            'ref port9 : PortDef9',
            'port10',
            'port11 : ~PortDef11',
        ]);
        const rows = node.compartments.find(c => c.title === 'ports')?.rows ?? [];
        assert.deepStrictEqual(keywords(rows[2]), ['redefines']);
        assert.deepStrictEqual(keywords(rows[3]), ['ref']);
    });

    test('Directed Features Compartment, p. 62', async () => {
        const r = await renderFixture('t10-directed-features');
        const node = r.node('PortDef1');
        assert.deepStrictEqual(texts(node.header), ['«port def»', 'PortDef1']);
        assert.deepStrictEqual(compartment(node, 'directed features'), [
            'in attribute1 : AttributeDef1',
            'out attribute2 : AttributeDef2',
            'inout attribute3 : AttributeDef3',
            'in item1 : ItemDef1',
            'out item2 : ItemDef2',
            'inout item3 : ItemDef3',
        ]);
        const rows = node.compartments.find(c => c.title === 'directed features')?.rows ?? [];
        assert.deepStrictEqual(rows.map(keywords), [['in'], ['out'], ['inout'], ['in'], ['out'], ['inout']]);
    });
});

suite('Diagram notation conformance: Table 11 (Connections)', () => {
    test('Nested Connection, p. 67', async () => {
        const r = await renderFixture('t11-nested-connection');
        const part2 = r.node('part2');
        const part3 = r.node('part3');
        assert.strictEqual(r.node('part4').parentId, part2.id);
        assert.strictEqual(r.node('part5').parentId, part3.id);
        assert.deepStrictEqual(texts(r.node('part4').header), ['«part»', 'part4 : Part4'], 'a nested part is named within its owner');
        const edge = r.edge('connection-graphical', 'part4', 'part5');
        assert.deepStrictEqual(edge.labels, ['«connection» connection1 : ConnectionDef1']);
        assert.ok(!r.scene.nodes.some(node => node.id.endsWith('connection1')));
    });

    test('Proxy Connection, p. 67', async () => {
        const r = await renderFixture('t11-proxy-connection');
        assert.ok(!r.scene.nodes.some(node => node.id.endsWith('part4') || node.id.endsWith('part5')), 'one level deep: part4 and part5 are not drawn');
        const part2 = r.node('part2');
        const part3 = r.node('part3');
        assert.deepStrictEqual(part2.compartments, [], 'the hidden nesting is not listed instead');
        const proxy4 = r.port('part4');
        const proxy5 = r.port('part5');
        assert.strictEqual(proxy4.production, 'proxy-v');
        assert.strictEqual(proxy4.label, '.part4');
        assert.strictEqual(proxy5.label, '.part5');
        assert.strictEqual(proxy4.nodeId, part2.id);
        assert.strictEqual(proxy5.nodeId, part3.id);
        assert.strictEqual(proxy4.side, 'right', 'facing the connection');
        assert.strictEqual(proxy5.side, 'left');
        assertOnBoundary(proxy4, part2);
        assertOnBoundary(proxy5, part3);
        assert.ok(proxy4.labelBox && inside(proxy4.labelBox, part2.box));
        r.edge('connection-graphical', 'part4', 'part5');
    });

    test('Binding Connection, p. 67', async () => {
        const r = await renderFixture('t11-binding-connection');
        const binding = r.edge('binding-connection', 'part4R', 'part4');
        assert.deepStrictEqual(binding.labels, ['=']);
        assert.strictEqual(binding.sourceMarker, 'none');
        assert.strictEqual(binding.targetMarker, 'none');
        assert.strictEqual(r.node('part4R').dashed, true);
        assert.strictEqual(r.edge('noncomposite-feature-membership', 'part2', 'part4R').sourceMarker, 'diamond-hollow');
        assert.strictEqual(r.edge('composite-feature-membership', 'part3', 'part4').sourceMarker, 'diamond-filled');
    });


    test('Connection, p. 66', async () => {
        const r = await renderFixture('t11-connection');
        const edge = r.edge('connection-graphical', 'part1', 'part2');
        assert.strictEqual(edge.line, 'solid');
        assert.strictEqual(edge.sourceMarker, 'none');
        assert.strictEqual(edge.targetMarker, 'none');
        assert.deepStrictEqual(edge.labels, ['«connection» connection1 : ConnectionDef1']);
        assert.ok(!r.scene.nodes.some(node => node.id.endsWith('::connection1')), 'the connection is an edge, not a node');
        assert.deepStrictEqual(texts(r.node('part1').header), ['«part»', 'part1 : Part1'], 'members of an exposed namespace are not qualified');
        assert.deepStrictEqual(texts(r.node('part2').header), ['«part»', 'part2 : Part2']);
    });
});

suite('Diagram notation conformance: Table 11 n-ary connections', () => {
    test('Connection (n-ary with 3 ends), p. 66', async () => {
        const r = await renderFixture('t11-nary-connection');
        const dots = r.scene.nodes.filter(node => node.production === 'n-ary-connection-dot');
        assert.strictEqual(dots.length, 1, 'one dot for the connection');
        const dot = dots[0];
        assert.deepStrictEqual(texts(dot.header), ['connection1 : ConnectionDef1'], 'the dot is named with the declaration, no keyword');
        assert.ok(dot.box.width <= 16 && Math.abs(dot.box.width - dot.box.height) < 0.5, 'a small round dot');
        const segments = r.scene.edges.filter(edge => edge.production === 'n-ary-segment');
        assert.strictEqual(segments.length, 3, 'a segment to each end');
        for (const part of ['part1', 'part2', 'part3']) {
            const segment = r.edge('n-ary-segment', dot.id, part);
            assert.strictEqual(segment.line, 'solid');
            assert.strictEqual(segment.sourceMarker, 'none');
            assert.strictEqual(segment.targetMarker, 'none');
            assert.deepStrictEqual(segment.labels, [], 'no role names written, none shown');
        }
        assert.ok(!r.scene.edges.some(edge => edge.production === 'connection-graphical'), 'not drawn as a binary connection');
    });

    test('role names and multiplicities of the ends label the segments at the ends', async () => {
        const model = JSON.parse(readFileSync(join(FIXTURE_DIR, 't11-nary-connection.sysml.lsp.json'), 'utf8'));
        const visit = (elements: { name?: string; ends?: { path: string; name?: string; multiplicity?: string }[]; children?: unknown[] }[]): void => {
            for (const element of elements) {
                if (element.name === 'connection1' && element.ends) {
                    element.ends[0].name = 'end1';
                    element.ends[0].multiplicity = '[0..1]';
                    element.ends[2].name = 'end3';
                }
                visit((element.children ?? []) as typeof elements);
            }
        };
        visit(model.elements);
        const index = new ModelIndex(model, [undefined]);
        const graph = buildDiagramGraph(index, declaredViews(index)[0], DEFAULT_NODE_OPTIONS);
        const segments = graph.edges.filter(edge => edge.production === 'n-ary-segment');
        const labelOf = (end: string): string[] => segments.find(edge => edge.target.endsWith(end))?.labels.flatMap(l => l.lines.map(lineText)) ?? [];
        assert.deepStrictEqual(labelOf('part1'), ['end1', '[0..1]']);
        assert.deepStrictEqual(labelOf('part2'), []);
        assert.deepStrictEqual(labelOf('part3'), ['end3']);
        assert.ok(segments.every(edge => edge.labels.every(label => label.placement === 'target')), 'labels sit at the end, not at the dot');
    });
});

suite('Diagram notation conformance: Table 25 (Diagrams)', () => {
    test('General View: views nested in a view, p. 155', async () => {
        const r = await renderFixture('t25-general-view');
        assert.strictEqual(r.scene.frame.tab, '«view» view1 : ViewDef1');
        const view11 = r.node('view1_1');
        const view12 = r.node('view1_2');
        for (const [view, title] of [[view11, '«view» view1_1'], [view12, '«view» view1_2']] as const) {
            assert.strictEqual(view.production, 'framed-view');
            assert.deepStrictEqual(texts(view.header), [title]);
            assert.strictEqual(view.parentId, undefined);
        }
        assert.strictEqual(r.node('Part1').parentId, view11.id, 'Part1 is drawn inside view1_1');
        assert.strictEqual(r.node('part1').parentId, view12.id, 'part1 is drawn inside view1_2');
        assert.deepStrictEqual(texts(r.node('part1').header), ['«part»', 'part1 : Part1']);
        assert.strictEqual(r.node('Action1').parentId, undefined);
        assert.strictEqual(r.edge('definition', 'action1', 'Action1').targetMarker, 'triangle-hollow-dots2');
        assert.ok(!r.scene.edges.some(edge => edge.production === 'definition' && edge.source.endsWith('::part1')),
            'relationships between elements of different views are not drawn');
    });

    test('Tree View, p. 155', async () => {
        const r = await renderFixture('t25-tree-view');
        assert.strictEqual(r.graph.layout, 'tree');
        assert.strictEqual(r.scene.frame.tab, '«view» vehiclePartsTree : PartsTree');
        assert.strictEqual(r.scene.nodes.length, 7, 'vehicle_b::** exposes vehicle_b and all its parts');
        assert.deepStrictEqual(texts(r.node('vehicle_b').header), ['«part»', 'vehicle_b : Vehicle']);
        assert.deepStrictEqual(texts(r.node('frontWheel').header), ['«part»', 'frontWheel : Wheel [2]']);
        for (const [owner, part] of [['vehicle_b', 'frontAxleAssembly'], ['vehicle_b', 'rearAxleAssembly'],
            ['frontAxleAssembly', 'frontAxle'], ['frontAxleAssembly', 'frontWheel'], ['rearAxleAssembly', 'rearAxle'], ['rearAxleAssembly', 'rearWheel']]) {
            const edge = r.edge('composite-feature-membership', owner, part);
            assert.strictEqual(edge.sourceMarker, 'diamond-filled', `◆ at ${owner}`);
            assert.ok(r.node(owner).box.y + r.node(owner).box.height <= r.node(part).box.y, `${owner} is above ${part}`);
        }
        for (const node of r.scene.nodes) assert.deepStrictEqual(node.compartments, [], `${node.id}: parts drawn as nodes are not listed`);
    });

    test('Nested View, p. 156', async () => {
        const r = await renderFixture('t25-nested-view');
        assert.strictEqual(r.graph.layout, 'nested');
        assert.strictEqual(r.scene.frame.tab, '«view» vehiclePartsInterconnection : PartsInterconnection');
        assert.deepStrictEqual(r.scene.frame.infoTopRight, ['expose vehicle_b::**', 'filter @SysML::PartUsage or @SysML::ConnectionUsage']);
        // The note to the figure: the info compartment renders the view's ProjectInfo metadata.
        assert.deepStrictEqual(r.scene.frame.infoBottomRight, ['Date: 2024-06-05', 'Status: Draft', 'Project: My Project XYZ', 'Author: John Doe']);
        const vehicle = r.node('vehicle_b');
        const front = r.node('frontAxleAssembly');
        const rear = r.node('rearAxleAssembly');
        assert.strictEqual(vehicle.parentId, undefined);
        assert.strictEqual(front.parentId, vehicle.id);
        assert.strictEqual(rear.parentId, vehicle.id);
        assert.strictEqual(r.node('frontAxle').parentId, front.id);
        assert.strictEqual(r.node('rearWheel').parentId, rear.id);
        assert.deepStrictEqual(vehicle.compartments, [], 'the filter hides the attribute; the graphical compartment shows the parts');
        assert.ok(!r.scene.nodes.some(node => node.id.endsWith('::mass')), 'attributes do not pass the filter');
        assert.ok(!r.scene.edges.some(edge => edge.production.endsWith('feature-membership')), 'nesting shows membership');
        assert.deepStrictEqual(r.edge('connection-graphical', 'frontAxle', 'frontWheel').labels, []);
        r.edge('connection-graphical', 'rearAxle', 'rearWheel');
        assert.ok(Math.abs(front.box.y - rear.box.y) < 1, 'the assemblies sit side by side, as in the figure');
    });

    test('a diagram is a framed view whose tab is the view name compartment', async () => {
        const r = await renderFixture('t04-defined-by');
        assert.strictEqual(r.scene.frame.tab, '«view» fig : GeneralView');
        assert.deepStrictEqual(r.scene.frame.infoTopRight, ['expose Part1', 'expose part1']);
        for (const node of r.scene.nodes) {
            const f = r.scene.frame.box;
            assert.ok(node.box.x >= f.x && node.box.y >= f.y && node.box.x + node.box.width <= f.x + f.width
                && node.box.y + node.box.height <= f.y + f.height, `${node.id} lies inside the frame`);
        }
    });
});

suite('Diagram notation conformance: Table 15 (Actions)', () => {
    test('Action with Graphical Compartment showing standard action flow view, p. 88', async () => {
        const r = await renderFixture('t15-action-graphical-compartment');
        assert.strictEqual(r.scene.frame.tab, '«view» fig : ActionFlowView');
        const action1 = r.node('action1');
        assert.deepStrictEqual(texts(action1.header), ['«action»', 'action1 : Action1']);
        assert.strictEqual(action1.corner, 'rounded', 'an action usage has rounded corners');
        assert.deepStrictEqual(action1.compartments, [], 'subactions are drawn, not listed');
        for (const name of ['action2', 'action3']) {
            const child = r.node(name);
            assert.strictEqual(child.parentId, action1.id);
            assert.ok(inside(child.box, action1.box), `${name} lies in the action flow compartment`);
        }
        assert.deepStrictEqual(texts(r.node('action2').header), ['«action»', 'action2 : Action2']);
        // Parameters are pins on the boundary: in left, out right.
        for (const [pin, owner, side] of [
            ['action1.input1', action1, 'left'], ['action1.output1', action1, 'right'],
            ['action2.input2', r.node('action2'), 'left'], ['action2.output2', r.node('action2'), 'right'],
        ] as const) {
            const port = r.port(pin);
            assert.strictEqual(port.side, side, `${pin} sits on the ${side}`);
            assert.strictEqual(port.production, `param-${side[0]}`);
            const edgeX = side === 'left' ? owner.box.x : owner.box.x + owner.box.width;
            assert.ok(Math.abs(port.box.x + port.box.width / 2 - edgeX) <= 1, `${pin} straddles the boundary`);
        }
        const flow = r.edge('flow', 'action2.output2', 'action3.input3');
        assert.strictEqual(flow.line, 'solid');
        assert.strictEqual(flow.targetMarker, 'arrow-filled');
        for (const [source, target] of [['action1.input1', 'action2.input2'], ['action3.output3', 'action1.output1']]) {
            const binding = r.edge('binding-connection', source, target);
            assert.deepStrictEqual(binding.labels, ['=']);
            assert.strictEqual(binding.targetMarker, 'none');
        }
    });

    test('Actions with and without Conditional Succession, p. 91', async () => {
        const r = await renderFixture('t15-conditional-succession');
        const guarded = r.edge('aflow-succession', 'action1', 'action2');
        assert.strictEqual(guarded.line, 'dashed', 'a succession is dashed');
        assert.strictEqual(guarded.targetMarker, 'arrow-open');
        assert.deepStrictEqual(guarded.labels, ['[guard1]']);
        const plain = r.edge('aflow-succession', 'action3', 'action4');
        assert.deepStrictEqual(plain.labels, [], 'an unconditional succession has no label');
        assert.ok(!r.scene.nodes.some(node => node.id.endsWith('guard1')), 'attributes are not action flow nodes');
    });

    test('Actions with Control Nodes, p. 92', async () => {
        const r = await renderFixture('t15-control-nodes');
        const symbols = Object.fromEntries(r.scene.nodes.filter(node => node.compartments.length === 0 && node.production.endsWith('-node'))
            .map(node => [node.id.replace(/^Fixture::context\./, ''), node.production]));
        assert.deepStrictEqual(symbols, {
            '#start': 'start-node', 'fork1': 'fork-node', 'join1': 'join-node', 'decision1': 'decision-node',
            'merge1': 'merge-node', '#terminate1': 'terminate-node',
        });
        assert.deepStrictEqual(texts(r.node('fork1').header), ['fork1'], 'a control node is named beside its symbol, without a keyword');
        assert.deepStrictEqual(texts(r.node('#start').header), []);
        const fork = r.node('fork1').box;
        assert.ok(fork.height > 4 * fork.width, 'fork is a bar across the flow');
        const sequence: [string, string][] = [
            ['#start', 'fork1'], ['fork1', 'action1'], ['fork1', 'action2'], ['action1', 'join1'], ['action2', 'join1'],
            ['join1', 'decision1'], ['action3', 'merge1'], ['action4', 'merge1'], ['merge1', '#terminate1'],
        ];
        for (const [source, target] of sequence) assert.deepStrictEqual(r.edge('aflow-succession', source, target).labels, []);
        assert.deepStrictEqual(r.edge('aflow-succession', 'decision1', 'action3').labels, ['[guard2]']);
        assert.deepStrictEqual(r.edge('aflow-succession', 'decision1', 'action4').labels, ['[guard1]']);
        assert.ok(r.svg.includes('sysml-symbol--filled') && r.svg.includes('sysml-symbol-cross'), 'start is filled, terminate crossed');
        // The branches of a decision leave from separate vertices, and those of a merge arrive at separate vertices.
        const key = (p: { x: number; y: number }): string => `${Math.round(p.x)},${Math.round(p.y)}`;
        const starts = ['action3', 'action4'].map(target => key(r.edge('aflow-succession', 'decision1', target).points[0]));
        assert.notStrictEqual(starts[0], starts[1], 'decision branches leave from different vertices');
        const ends = ['action3', 'action4'].map(source => { const p = r.edge('aflow-succession', source, 'merge1').points; return key(p[p.length - 1]); });
        assert.notStrictEqual(ends[0], ends[1], 'merge branches arrive at different vertices');
        const decision = r.node('decision1').box;
        for (const start of starts) {
            const [x, y] = start.split(',').map(Number);
            const vertex = [[decision.x + decision.width / 2, decision.y], [decision.x + decision.width / 2, decision.y + decision.height],
                [decision.x + decision.width, decision.y + decision.height / 2]].some(([vx, vy]) => Math.abs(vx - x) <= 1 && Math.abs(vy - y) <= 1);
            assert.ok(vertex, `a branch leaves from a vertex of the diamond (${start})`);
        }
    });

    test('Perform Actions Swimlanes, p. 90', async () => {
        const r = await renderFixture('t15-swimlanes');
        const lane1 = r.node('#lane:Fixture::part0::part1');
        const lane2 = r.node('#lane:Fixture::part0::part2');
        assert.deepStrictEqual(texts(lane1.header), ['«performer»', 'part0.part1']);
        assert.deepStrictEqual(texts(lane2.header), ['«performer»', 'part0.part2']);
        assert.strictEqual(lane1.dashed, true, 'a swimlane is dashed');
        assert.strictEqual(r.node('action1').parentId, lane1.id);
        assert.strictEqual(r.node('action4').parentId, lane1.id);
        assert.strictEqual(r.node('action2').parentId, lane2.id);
        assert.strictEqual(r.node('action3').parentId, lane2.id);
        // Lanes are columns side by side, edge to edge and equally tall, as in the figure.
        assert.strictEqual(lane1.box.y, lane2.box.y);
        assert.strictEqual(lane1.box.height, lane2.box.height, 'lanes are equally tall');
        assert.ok(Math.abs(lane1.box.x + lane1.box.width - lane2.box.x) <= 1, 'lanes lie edge to edge');
        for (const name of ['action1', 'action2', 'action3', 'action4']) {
            const node = r.node(name);
            const lane = r.scene.nodes.find(n => n.id === node.parentId);
            assert.ok(lane && inside(node.box, lane.box), `${name} lies in its lane`);
        }
        // The flow runs down: each step below the one before.
        const order = ['#start', 'action1', 'action2', 'action3', 'action4', '#done'];
        for (let i = 1; i < order.length; i++) {
            assert.ok(r.node(order[i]).box.y > r.node(order[i - 1]).box.y, `${order[i]} lies below ${order[i - 1]}`);
            const edge = r.edge('aflow-succession', order[i - 1], order[i]);
            for (let k = 1; k < edge.points.length; k++) {
                const [a, b] = [edge.points[k - 1], edge.points[k]];
                assert.ok(Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5, `${edge.id} is orthogonal`);
            }
        }
        assert.ok(Math.abs(r.node('#start').box.x + r.node('#start').box.width / 2
            - (r.node('action1').box.x + r.node('action1').box.width / 2)) < 0.5, 'a flow within a lane runs straight down');
    });
});

suite('Diagram notation conformance: Table 17 (States)', () => {
    test('State with entry, do and exit actions, p. 115', async () => {
        const r = await renderFixture('t17-state-actions');
        const state1 = r.node('state1');
        assert.deepStrictEqual(texts(state1.header), ['«state»', 'state1 : StateDef1']);
        assert.strictEqual(state1.corner, 'rounded');
        assert.deepStrictEqual(compartment(state1, 'state actions'), ['entry action1', 'do action2', 'exit action3']);
        const rows = r.graph.nodes[0].children[0].compartments[0].rows;
        assert.deepStrictEqual(rows.map(keywords), [['entry'], ['do'], ['exit']], 'entry, do and exit are keywords');
    });

    test('State with Graphical Compartment (sequential states) and Transition, p. 115-116', async () => {
        const r = await renderFixture('t17-composite-sequential');
        assert.strictEqual(r.scene.frame.tab, '«view» fig : StateTransitionView');
        const composite = r.node('compositeState1');
        assert.deepStrictEqual(texts(composite.header), ['«state»', 'compositeState1']);
        for (const name of ['state1', 'state2', '#start', '#done']) {
            assert.strictEqual(r.node(name).parentId, composite.id);
            assert.ok(inside(r.node(name).box, composite.box), `${name} lies in the state transition compartment`);
        }
        assert.strictEqual(r.node('#start').production, 'start-node');
        assert.strictEqual(r.node('#done').production, 'done-node');
        const transition = r.edge('transition', 'state1', 'state2');
        assert.strictEqual(transition.line, 'solid');
        assert.strictEqual(transition.targetMarker, 'arrow-open');
        assert.deepStrictEqual(transition.labels, ['Trigger1[guard1] / action1']);
        assert.deepStrictEqual(r.edge('transition', '#start', 'state1').labels, [], 'entry; then state1;');
        assert.deepStrictEqual(r.edge('transition', 'state2', '#done').labels, [], 'then done;');
        assert.ok(!r.scene.nodes.some(node => node.id.includes('#c')), 'the transition is an edge, not a node');
    });

    test('State with Graphical Compartment (parallel states), p. 115', async () => {
        const r = await renderFixture('t17-composite-parallel');
        const composite = r.node('compositeState2');
        assert.deepStrictEqual(texts(composite.header), ['«state»', 'compositeState2', '«parallel»']);
        const state1 = r.node('compositeState2.state1');
        const state2 = r.node('compositeState2.state2');
        assert.strictEqual(state1.parentId, composite.id);
        assert.strictEqual(state2.parentId, composite.id);
        assert.ok(Math.abs(state1.box.y - state2.box.y) < 1, 'regions lie side by side');
        assert.ok(state1.box.x + state1.box.width <= state2.box.x || state2.box.x + state2.box.width <= state1.box.x, 'regions do not overlap');
        assert.deepStrictEqual(texts(r.node('state1.1').header), ['«state»', "'state1.1'"]);
        assert.strictEqual(r.node('state1.1').parentId, state1.id);
        r.edge('transition', 'state1.#start', 'state1.1');
        r.edge('transition', 'state2.#start', 'state2.1');
        assert.ok(!r.scene.edges.some(edge => edge.source.startsWith(state1.id) && edge.target.startsWith(state2.id)), 'no transitions between regions');
    });
});

suite('Diagram notation conformance: send and accept actions (8.2.3.17)', () => {
    test('Accept Action, p. 97', async () => {
        const r = await renderFixture('t15-accept-action');
        const trigger = r.node('trigger1');
        assert.strictEqual(trigger.production, 'accept-action-node');
        assert.deepStrictEqual(texts(trigger.header), ['«accept action»', 'trigger1', 'scene : Scene via viewPort']);
        assert.ok(r.svg.includes('sysml-action-flag-accept'));
    });

    test('Send Action, p. 97', async () => {
        const r = await renderFixture('t15-send-action');
        const send = r.node('send1');
        assert.strictEqual(send.production, 'send-action-node');
        assert.deepStrictEqual(texts(send.header), ['«send action»', 'send1', 'new Picture() via displayPort']);
        assert.ok(r.svg.includes('sysml-action-flag-send'));
    });

    test('send-action-node and accept-action-node: flag, keyword and expression', async () => {
        const r = await renderFixture('t15-send-accept');
        const nodes = r.scene.nodes.filter(node => node.production === 'send-action-node' || node.production === 'accept-action-node');
        assert.deepStrictEqual(nodes.map(node => [node.production, texts(node.header)]).sort(), [
            ['accept-action-node', ['«accept action»', 'reply : Reply']],
            ['accept-action-node', ['«accept action»', 'when limit > 10']],
            ['send-action-node', ['«send action»', 'notify', 'reply via server']],
            ['send-action-node', ['«send action»', 'req to server']],
        ].sort());
        for (const node of nodes) assert.strictEqual(node.corner, 'rounded', 'an action usage has rounded corners');
        const notify = r.node('notify');
        assert.deepStrictEqual(keywords(notify.header[2]), ['via'], 'to, via and when are keywords');
        assert.strictEqual((r.svg.match(/sysml-action-flag-send/g) ?? []).length, 2);
        assert.strictEqual((r.svg.match(/sysml-action-flag-accept/g) ?? []).length, 2);
        // Unnamed send and accept actions are wired by the names the server gives their successions (`send#1`, `accept#1`).
        const flow = r.scene.edges.filter(edge => edge.production === 'aflow-succession');
        assert.strictEqual(flow.length, 5, 'start → send → accept → notify → accept → done');
        assert.ok(flow.some(edge => edge.source.endsWith('#start')) && flow.some(edge => edge.target.endsWith('#done')));
    });

    test('a state\'s entry send and do accept are state actions', async () => {
        const r = await renderFixture('t17-state-send-accept');
        assert.deepStrictEqual(compartment(r.node('waiting'), 'state actions'), [
            'entry send Ping() to peer', 'do accept pong : Pong', 'exit action1',
        ]);
        const rows = r.graph.nodes[0].children[0].compartments[0].rows;
        assert.deepStrictEqual(rows.map(keywords), [['entry', 'send', 'to'], ['do', 'accept'], ['exit']]);
    });

    test('Action with Until Loop (body in textual notation), p. 93', async () => {
        const r = await renderFixture('t15-until-loop');
        const outer = r.node('actionWithLoop1');
        assert.deepStrictEqual(outer.compartments.map(c => c.title), ['attributes', 'action flow'],
            'the action\'s attributes above its titled action flow');
        assert.deepStrictEqual(compartment(outer, 'attributes'), ['x : Integer', 'increment : Integer = 1', 'y : Integer']);
        const assign = r.scene.nodes.find(node => node.production === 'assign-action-node');
        assert.ok(assign, 'an «assign» node');
        assert.deepStrictEqual(texts(assign.header), ['«assign»', 'x := 1']);
        assert.strictEqual(assign.corner, 'rounded');
        const loop = r.node('loop1');
        assert.strictEqual(loop.production, 'while-loop-action-node');
        assert.deepStrictEqual(texts(loop.header), ['«loop»', 'loop1']);
        assert.deepStrictEqual(loop.compartments.map(c => c.title), ['loop body', 'until condition']);
        assert.deepStrictEqual(compartment(loop, 'loop body'), ['assign y := 2*x', 'then assign x := x + increment']);
        assert.deepStrictEqual(compartment(loop, 'until condition'), ['x >= 10']);
        assert.deepStrictEqual(loop.compartments[0].rows.map(keywords), [['assign'], ['then', 'assign']], 'keywords of the body in bold');
        // start → «assign» → loop1 → done; the loop's own body is text, not nodes.
        assert.strictEqual(r.scene.edges.filter(edge => edge.production === 'aflow-succession').length, 3);
        r.edge('aflow-succession', assign.id.split('.').pop() as string, 'loop1');
        assert.strictEqual(r.scene.nodes.filter(node => node.production === 'assign-action-node').length, 1);
    });

    test('Action with Until Loop (body in graphical notation), p. 94', async () => {
        const r = await renderFixture('t15-until-loop-graphical');
        const loop = r.node('loop1');
        assert.strictEqual(loop.production, 'while-loop-action-node');
        assert.deepStrictEqual(texts(loop.header), ['«loop»', 'loop1']);
        assert.deepStrictEqual(loop.compartments.map(c => [c.title, texts(c.rows)]), [['loop body', []], ['until condition', ['x >= 10']]]);
        const body = r.scene.nodes.filter(node => node.parentId === loop.id);
        assert.deepStrictEqual(body.map(node => texts(node.header)).sort(), [['«assign»', 'x := x + increment'], ['«assign»', 'y := 2*x']]);
        for (const node of body) {
            assert.ok(node.box.y > loop.box.y + 40 && node.box.y + node.box.height < loop.box.y + loop.box.height - 30,
                'the body\'s actions lie between the loop body title and the until condition');
        }
        // The body's own succession (assign#1 -> assign#2 within the loop) is drawn inside it.
        const inner = r.scene.edges.filter(edge => edge.source.startsWith(`${loop.id}.`) && edge.target.startsWith(`${loop.id}.`));
        assert.strictEqual(inner.length, 1);
        assert.strictEqual(inner[0].production, 'aflow-succession');
        r.edge('aflow-succession', 'loop1', '#done');
    });

    test('a while or for loop\'s body as an action flow: condition or iterator above it', async () => {
        for (const [name, loopName, title] of [['t15-while-loop', 'loop2', 'while condition'], ['t15-for-loop', 'forLoop1', 'for iterator']]) {
            const r = await renderFixture(name, { actionBodies: 'graphical' });
            const loop = r.node(loopName);
            assert.deepStrictEqual(loop.compartments.map(c => c.title), [title, 'loop body'], name);
            assert.ok(r.scene.nodes.some(node => node.parentId === loop.id && node.production === 'assign-action-node'), name);
        }
    });

    test('Action with While Loop (body in textual notation), p. 95', async () => {
        const r = await renderFixture('t15-while-loop');
        const loop = r.node('loop2');
        assert.deepStrictEqual(loop.compartments.map(c => c.title), ['while condition', 'loop body']);
        assert.deepStrictEqual(compartment(loop, 'while condition'), ['x < 10']);
        assert.deepStrictEqual(compartment(r.node('actionWithLoop2'), 'attributes'), ['increment : Integer = 1'],
            'directed attributes are parameters on the boundary, not attributes');
        assert.deepStrictEqual(r.scene.ports.map(port => [port.label, port.side]).sort(), [['x : Integer', 'left'], ['y : Integer', 'right']]);
    });

    test('Action with For Loop, p. 96', async () => {
        const r = await renderFixture('t15-for-loop');
        const loop = r.node('forLoop1');
        assert.strictEqual(loop.production, 'for-loop-action-node');
        assert.deepStrictEqual(texts(loop.header), ['«loop»', 'forLoop1']);
        assert.deepStrictEqual(loop.compartments.map(c => c.title), ['for iterator', 'loop body']);
        assert.deepStrictEqual(compartment(loop, 'for iterator'), ['i : Integer in 1..n']);
        assert.deepStrictEqual(keywords(loop.compartments[0].rows[0]), ['in']);
        assert.deepStrictEqual(compartment(loop, 'loop body'), ['assign y := y + i']);
        assert.deepStrictEqual(r.node('actionWithLoop3').compartments, [], 'no attributes: the action flow is untitled');
    });

    test('If-Then and If-Then-Else Structured Control Actions, pp. 96-97', async () => {
        const r = await renderFixture('t15-if-then');
        const ifThen = r.node('ifThenAction');
        assert.strictEqual(ifThen.production, 'if-else-action-node');
        assert.deepStrictEqual(texts(ifThen.header), ['«if»', 'ifThenAction']);
        assert.deepStrictEqual(ifThen.compartments.map(c => [c.title, texts(c.rows)]), [
            ['if condition', ['a < 0']], ['then body', ['assign a := -a']],
        ]);
        assert.deepStrictEqual(r.node('ifThenElseAction').compartments.map(c => [c.title, texts(c.rows)]), [
            ['if condition', ['a >= 20']], ['then body', ['assign b := 100']], ['else body', ['assign b := 0']],
        ]);
    });

    test('Accept Action (with succession flow to next action), p. 97', async () => {
        const r = await renderFixture('t15-accept-succession-flow');
        assert.deepStrictEqual(texts(r.node('trigger1').header), ['«accept action»', 'trigger1', 'scene : Scene via viewPort']);
        const payload = r.port('trigger1.scene');
        assert.deepStrictEqual([payload.label, payload.side], ['scene : Scene', 'right'], 'the payload leaves on a pin');
        const flow = r.edge('succession-flow', 'trigger1.scene', 'action2.scene');
        assert.strictEqual(flow.line, 'dashed');
        assert.strictEqual(r.scene.edges.length, 1, 'a succession flow is drawn once, not also as a succession');
    });

    test('Send Action (with succession flow from other action), p. 98', async () => {
        const r = await renderFixture('t15-send-succession-flow');
        assert.deepStrictEqual(texts(r.node('send1').header), ['«send action»', 'send1', 'shoot.picture via displayPort'],
            'what flows into the payload is shown as what is sent');
        const payload = r.port('send1.payload');
        assert.deepStrictEqual([payload.label, payload.side], ['payload', 'left']);
        r.edge('succession-flow', 'shoot.picture', 'send1.payload');
        assert.strictEqual(r.scene.edges.length, 1);
    });

    test('Accept and Send Action Flow, p. 99', async () => {
        const r = await renderFixture('t15-accept-send-flow');
        assert.strictEqual(r.node('camera').production, 'part');
        assert.strictEqual(r.node('screen').production, 'part');
        const bindings = r.scene.edges.filter(edge => edge.production === 'binding-connection');
        assert.deepStrictEqual(bindings.map(edge => `${edge.source.split('::').pop()} = ${edge.target.split('::').pop()}`).sort(), [
            'camera.viewPort = takePicture.trigger.receiver',
            'screen.displayPort = takePicture.sendPicture.sender',
            'takePicture.shoot.picture = takePicture.sendPicture.picture',
            'takePicture.trigger.scene = takePicture.focus.scene',
        ]);
        for (const binding of bindings) assert.deepStrictEqual(binding.labels, ['=']);
        // Pins show their own names: no `:>> payload`, no `= shoot.picture` (the binding shows it).
        assert.deepStrictEqual(['trigger.receiver', 'focus.scene', 'sendPicture.picture', 'sendPicture.sender'].map(name => r.port(name).label),
            ['receiver', 'scene', 'picture', 'sender']);
        r.edge('succession-flow', 'focus.image', 'shoot.image');
        r.edge('aflow-succession', 'trigger', 'focus');
        r.edge('aflow-succession', 'shoot', 'sendPicture');
    });
});

suite('Diagram notation conformance: flows on connections (8.2.3.16)', () => {
    test('flow-on-connection: a flow node glyph on the connection, not a second line', async () => {
        const r = await renderFixture('t14-flow-on-connection');
        assert.strictEqual(r.scene.edges.length, 1, 'both flows are drawn on the one connection');
        const connection = r.edge('connection-graphical', 'tank.supply', 'engine.intake');
        assert.deepStrictEqual(connection.labels, ['Fuel Heat']);
        const edge = r.graph.edges[0];
        assert.deepStrictEqual(edge.flows?.map(flow => flow.forward), [true, false], 'Fuel flows tank → engine, Heat back');
        assert.strictEqual((r.svg.match(/sysml-flow-glyph/g) ?? []).length, 2);
    });
});

suite('Diagram notation conformance: ports, connections, interfaces, allocations (Tables 10-13)', () => {
    test('Port Definition and Port, Table 10 p. 62', async () => {
        const r = await renderFixture('t10-port-def-usage');
        assert.strictEqual(r.node('PortDef1').production, 'port-def');
        assert.deepStrictEqual(texts(r.node('port1').header), ['«port»', 'port1 : PortDef1']);
        r.edge('definition', 'port1', 'PortDef1');
    });

    test('Connection Definition and Connection with an ends compartment, Table 11 pp. 65-66', async () => {
        const r = await renderFixture('t11-connection-ends');
        assert.deepStrictEqual(compartment(r.node('ConnectionDef1'), 'ends'), ['end1 : Part1', 'end2 : Part2']);
        assert.deepStrictEqual(compartment(r.node('connection1'), 'ends'), ['end1 ::> part1', 'end2 ::> part2']);
    });

    test('Connection with end multiplicities, at its ends, Table 11 p. 66', async () => {
        const r = await renderFixture('t11-connection-multiplicity');
        const edge = r.edge('connection-graphical', 'part1', 'part2');
        assert.ok(edge.labels.includes('1') && edge.labels.includes('0..*'), `multiplicities in ${edge.labels}`);
        const model = JSON.parse(readFileSync(join(FIXTURE_DIR, 't11-connection-multiplicity.sysml.lsp.json'), 'utf8'));
        const index = new ModelIndex(model, [undefined]);
        const graph = buildDiagramGraph(index, declaredViews(index)[0], DEFAULT_NODE_OPTIONS);
        const labels = graph.edges.find(e => e.production === 'connection-graphical')?.labels ?? [];
        const at = (placement: string) => labels.filter(label => label.placement === placement).flatMap(label => label.lines.map(lineText));
        assert.deepStrictEqual(at('source'), ['1'], 'without brackets, at the source end');
        assert.deepStrictEqual(at('target'), ['0..*']);
        // Drawn beside their own ends, also when the connection is routed over a tree.
        const x = (cls: string) => Number(new RegExp(`sysml-edge-label--${cls}"[^>]*><text[^>]*x="([\\d.]+)"`).exec(r.svg)?.[1]);
        const [start, end] = [edge.points[0].x, edge.points[edge.points.length - 1].x];
        assert.ok(Math.abs(x('source') - start) < Math.abs(x('source') - end), 'source multiplicity at part1');
        assert.ok(Math.abs(x('target') - end) < Math.abs(x('target') - start), 'target multiplicity at part2');
    });

    test('Connection Definition as a line between its end definitions, with and without direction, Table 11 p. 65', async () => {
        const r = await renderFixture('t11-connection-def-graphical');
        assert.ok(!r.scene.nodes.some(node => node.id.endsWith('ConnectionDef1')), 'the definition is a line, not a node');
        const plain = r.edge('connection-def-graphical', 'Part1', 'Part2');
        for (const label of ['ConnectionDef1', 'end1 0..1', 'end2 1..*']) assert.ok(plain.labels.includes(label), `${label} in ${plain.labels}`);
        const directed = r.edge('connection-def-graphical-directed', 'Part1', 'Part2');
        for (const label of ['ConnectionDef2', 'sourceEnd 1..1', 'targetEnd 1..*']) assert.ok(directed.labels.includes(label), `${label} in ${directed.labels}`);
        assert.ok(r.svg.includes('connection-def-graphical-directed'));
    });

    test('Connection Definition (n-ary with 3 ends), Table 11 p. 66', async () => {
        const r = await renderFixture('t11-connection-def-nary');
        const dot = r.scene.nodes.find(node => node.production === 'n-ary-def-connection-dot');
        assert.ok(dot, 'a dot for the definition');
        assert.deepStrictEqual(texts(dot.header), ['ConnectionDef1']);
        const segments = r.scene.edges.filter(edge => edge.production === 'n-ary-def-segment');
        assert.deepStrictEqual(segments.map(edge => edge.target.split('::').pop()).sort(), ['Part1', 'Part2', 'Part3']);
        assert.ok(segments.some(edge => edge.labels.includes('end1 0..1')));
    });

    test('Connection (with direction indication), Table 11 p. 66', async () => {
        const r = await renderFixture('t11-connection-direction');
        const edge = r.edge('connection-graphical-directed', 'part1', 'part2');
        assert.deepStrictEqual(edge.labels, ['connection2 : ConnectionDef2']);
    });

    test('Connections Compartment, Table 11 p. 67', async () => {
        const r = await renderFixture('t11-connections-compartment');
        assert.deepStrictEqual(compartment(r.node('part1'), 'connections'),
            ['connection1 : ConnectionDef1 [1..*] connect a to b', 'connection2 : ConnectionDef2 connect b to a']);
    });

    test('Interface Definition and Interface Usage, Table 12 p. 75', async () => {
        const r = await renderFixture('t12-interface-def-usage');
        assert.deepStrictEqual(compartment(r.node('InterfaceDef1'), 'ends'), ['port1 : Port1', 'port2 : Port2']);
        r.edge('definition', 'interface1', 'InterfaceDef1');
    });

    test('Interfaces Compartment, Table 12 p. 75', async () => {
        const r = await renderFixture('t12-interfaces-compartment');
        const rows = r.node('part1').compartments.find(c => c.title === 'interfaces')?.rows ?? [];
        assert.deepStrictEqual(texts(rows), ['interface1 : InterfaceDef1 [1..*] connect pa to pb', 'interface2 : InterfaceDef2 connect pb to pa']);
        assert.deepStrictEqual(keywords(rows[0]), ['connect', 'to']);
    });

    test('Interface in an interconnection view, Table 12 p. 75', async () => {
        const r = await renderFixture('t12-interface-in-iv');
        const edge = r.edge('interface-connection', 'part1.p4', 'part2.p2');
        assert.deepStrictEqual(edge.labels, ['«interface» interface1 : InterfaceDef1']);
    });

    test('Allocation Definition, Table 13 p. 79', async () => {
        const r = await renderFixture('t13-allocation-def-usage');
        assert.strictEqual(r.node('AllocationDef1').production, 'allocation-def');
    });

    test('Allocation, Table 13 p. 79', async () => {
        const r = await renderFixture('t13-allocation');
        const edge = r.edge('allocate-relationship', 'part1', 'part2');
        assert.deepStrictEqual(edge.labels, ['«allocate»']);
        assert.ok(r.svg.includes('stroke-dasharray') || r.svg.includes('allocate-relationship'));
    });

    test('Allocation (with sub allocation), Table 13 p. 79', async () => {
        const r = await renderFixture('t13-allocation-sub');
        r.edge('allocate-relationship', 'part1', 'part2');
        r.edge('allocate-relationship', 'action1', 'action2');
    });

    test('Allocations Compartment, Table 13 p. 79', async () => {
        const r = await renderFixture('t13-allocations-compartment');
        assert.deepStrictEqual(compartment(r.node('part3'), 'allocations'), ['allocate part1.part1a to part3', 'allocate part3 to part2.part2a']);
    });
});

suite('Diagram notation conformance: flows, actions and states compartments (Tables 14, 15, 17)', () => {
    test('Flow, Table 14 p. 81', async () => {
        const r = await renderFixture('t14-flow');
        r.edge('flow', 'action1.item1', 'action2.item1');
    });

    test('Flows Compartment, Table 14 p. 82', async () => {
        const r = await renderFixture('t14-flows-compartment');
        assert.deepStrictEqual(compartment(r.node('context'), 'flows'), [
            'flow1 of ItemDef from part1.port1 to part2.port2',
            'flow2 from action1.output to action2.input',
            'action1.output to action2.input',
            'succession action1.output to action2.input',
            'message msg from part1.e1 to part2.e2',
        ]);
    });

    test('Message (in Interconnection View), Table 14 p. 82', async () => {
        const r = await renderFixture('t14-message-iv');
        r.edge('flow', 'part1.ev1', 'part2.ev2');
    });

    test('Action Definition and Action, Table 15 pp. 87-88', async () => {
        const r = await renderFixture('t15-action-def-usage');
        assert.deepStrictEqual(compartment(r.node('ActionDef1'), 'parameters'), ['in x']);
        assert.deepStrictEqual(compartment(r.node('action1'), 'parameters'), ['^in x']);
    });

    test('Actions, Perform Actions and Parameters Compartments, Table 15 p. 89', async () => {
        const r = await renderFixture('t15-actions-compartments');
        assert.deepStrictEqual(compartment(r.node('Part0'), 'actions'), ['action1 : ActionDef1 [1..*] ordered nonunique', 'action11']);
        assert.deepStrictEqual(compartment(r.node('Part0'), 'perform actions'), ['action10', 'action2 : ActionDef2']);
    });

    test('Performed By Compartment, Table 15 p. 92', async () => {
        const r = await renderFixture('t15-performed-by');
        assert.deepStrictEqual(compartment(r.node('takePicture'), 'performed by'), ['camera', 'phone']);
    });

    test('State Definition and State, Table 17 pp. 114-115', async () => {
        const r = await renderFixture('t17-state-def-usage');
        assert.deepStrictEqual(compartment(r.node('state1'), 'states'), ['^s1']);
        r.edge('definition', 'state1', 'StateDef1');
    });

    test('States and Exhibit States Compartments, Table 17 p. 117', async () => {
        const r = await renderFixture('t17-states-compartments');
        assert.deepStrictEqual(compartment(r.node('Part0'), 'states'), ['state1 : StateDef1 [1..*] ordered nonunique', 'state11']);
        assert.deepStrictEqual(compartment(r.node('Part0'), 'exhibit states'), ['state10', 'state2 : StateDef2']);
    });

    test('Exhibit State and Exhibit (shorthand notation), Table 17 p. 116', async () => {
        const r = await renderFixture('t17-exhibit');
        r.edge('exhibit-edge', 'part1', 'state1');
        assert.strictEqual(r.node('state2').production, 'exhibit-state-usage');
    });

    test('Exhibited By Compartment, Table 17 p. 117', async () => {
        const r = await renderFixture('t17-exhibited-by');
        assert.deepStrictEqual(compartment(r.node('operating'), 'exhibited by'), ['item1 : ItemDef1']);
    });
});

/**
 * One node per kind, shape by definition (square) or usage (rounded, dashed
 * for a reference), «keyword» over the name, and the kind's compartment in an
 * owner. Specification pages are not looked up yet (`p. ?` in the fixtures).
 */
suite('Diagram notation conformance: Tables 5-8, 18-20, 24, 26 (other definitions and usages)', () => {
    const shape = (node: { production: string; corner: string; dashed: boolean }) => `${node.production} ${node.corner}${node.dashed ? ' dashed' : ''}`;

    test('Attribute Definition, Attribute and Attributes Compartment, Table 5', async () => {
        const r = await renderFixture('t05-attributes');
        assert.strictEqual(shape(r.node('AttributeDef1')), 'attribute-def square');
        assert.deepStrictEqual(texts(r.node('AttributeDef1').header), ['«attribute def»', 'AttributeDef1']);
        assert.strictEqual(shape(r.node('attribute1')), 'attribute rounded');
        assert.deepStrictEqual(texts(r.node('attribute1').header), ['«attribute»', 'attribute1 : AttributeDef1']);
        assert.deepStrictEqual(compartment(r.node('Container'), 'attributes'), ['attribute2 : AttributeDef1', 'attribute3 : AttributeDef1 [0..1]']);
        assert.ok(r.edge('definition', 'attribute1', 'AttributeDef1'));
    });

    test('Enumeration Definition with its Enums Compartment, Table 6', async () => {
        const r = await renderFixture('t06-enumerations');
        assert.strictEqual(shape(r.node('EnumDef1')), 'enumeration-def square');
        assert.deepStrictEqual(texts(r.node('EnumDef1').header), ['«enum def»', 'EnumDef1']);
        assert.deepStrictEqual(compartment(r.node('EnumDef1'), 'enums'), ['literal1', 'literal2', 'literal3']);
    });

    test('Occurrence Definition, Occurrence, reference and Occurrences Compartment, Table 7', async () => {
        const r = await renderFixture('t07-occurrences');
        assert.strictEqual(shape(r.node('OccurrenceDef1')), 'occurrence-def square');
        assert.strictEqual(shape(r.node('occurrence1')), 'occurrence rounded');
        assert.strictEqual(shape(r.node('occurrence2')), 'occurrence-ref rounded dashed');
        assert.deepStrictEqual(texts(r.node('occurrence2').header), ['«ref occurrence»', 'occurrence2 : OccurrenceDef1']);
        assert.deepStrictEqual(compartment(r.node('Container'), 'occurrences'), ['occurrence3 : OccurrenceDef1', 'ref occurrence4 : OccurrenceDef1']);
    });

    test('Item Definition, Item, reference and Items Compartment, Table 8', async () => {
        const r = await renderFixture('t08-items');
        assert.strictEqual(shape(r.node('ItemDef1')), 'item-def square');
        assert.strictEqual(shape(r.node('item1')), 'item rounded');
        assert.strictEqual(shape(r.node('item2')), 'item-ref rounded dashed');
        assert.deepStrictEqual(texts(r.node('item2').header), ['«ref item»', 'item2 : ItemDef1']);
        assert.deepStrictEqual(compartment(r.node('Container'), 'items'), ['item3 : ItemDef1', 'ref item4 : ItemDef1 [*]']);
    });

    for (const [table, fixture, kind, Def, use, title] of [
        ['Table 18', 't18-calculations', 'calc', 'CalcDef1', 'calc', 'calcs'],
        ['Table 19', 't19-constraints', 'constraint', 'ConstraintDef1', 'constraint', 'constraints'],
        ['Table 20', 't20-requirements', 'requirement', 'RequirementDef1', 'requirement', 'requirements'],
    ] as const) {
        test(`${kind} definition, usage and compartment, ${table}`, async () => {
            const r = await renderFixture(fixture);
            assert.strictEqual(shape(r.node(Def)), `${kind}-def square`);
            assert.deepStrictEqual(texts(r.node(Def).header), [`«${kind} def»`, Def]);
            assert.strictEqual(shape(r.node(`${use}1`)), `${kind} rounded`);
            assert.deepStrictEqual(texts(r.node(`${use}1`).header), [`«${kind}»`, `${use}1 : ${Def}`]);
            assert.deepStrictEqual(compartment(r.node('Container'), title), [`${use}2 : ${Def}`]);
            assert.ok(r.edge('definition', `${use}1`, Def));
        });
    }

    test('View and Viewpoint Definitions, Viewpoint and Views Compartment, Table 24', async () => {
        const r = await renderFixture('t24-views');
        assert.strictEqual(shape(r.node('ViewDef1')), 'view-def square');
        assert.deepStrictEqual(texts(r.node('ViewDef1').header), ['«view def»', 'ViewDef1']);
        assert.strictEqual(shape(r.node('ViewpointDef1')), 'viewpoint-def square');
        assert.strictEqual(shape(r.node('viewpoint1')), 'viewpoint rounded');
        assert.deepStrictEqual(texts(r.node('viewpoint1').header), ['«viewpoint»', 'viewpoint1 : ViewpointDef1']);
        assert.deepStrictEqual(compartment(r.node('Container'), 'views'), ['view2 : ViewDef1'], 'a view usage is listed as a feature');
    });

    test('Metadata Definition, Table 26', async () => {
        const r = await renderFixture('t26-metadata');
        assert.strictEqual(shape(r.node('MetadataDef1')), 'metadata-def square');
        assert.deepStrictEqual(texts(r.node('MetadataDef1').header), ['«metadata def»', 'MetadataDef1']);
    });
});
