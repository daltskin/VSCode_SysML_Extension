/**
 * Notation conformance: one test per row of the SysML v2 specification's
 * representative-notation tables (Part 1, clause 7) that the document renderer
 * draws. Each fixture holds the row's textual notation; the assertions encode
 * the row's graphical notation as the scene must draw it.
 */
import * as assert from 'assert';
import type { Box } from '../diagram/layout/layout';
import type { SceneNodeInfo, ScenePortInfo } from '../diagram/notation/scene';
import { compartment, keywords, renderFixture, texts } from './helpers/notationFixtures';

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
        // The row also lists aliases («alias» P::PartDefAlias1, …); the language
        // server does not report an alias's target, so they cannot be shown yet.
        const r = await renderFixture('t04-name-definition-specialized');
        const def1 = r.node('PartDef1');
        assert.deepStrictEqual(texts(def1.header), ['«part def»', 'PartDef1 :> PartDef0']);
        assert.deepStrictEqual(keywords(def1.header[1]), [':>']);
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
