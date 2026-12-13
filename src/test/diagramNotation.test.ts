/**
 * Notation conformance: one test per row of the SysML v2 specification's
 * representative-notation tables (Part 1, clause 7) that the document renderer
 * draws. Each fixture holds the row's textual notation; the assertions encode
 * the row's graphical notation as the scene must draw it.
 */
import * as assert from 'assert';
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

    test('Variant Membership, p. 38', async () => {
        const r = await renderFixture('t04-variant-membership');
        assert.deepStrictEqual(texts(r.node('part1').header), ['«variation part»', 'part1 : Part1']);
        assert.deepStrictEqual(texts(r.node('part1a').header), ['«variant part»', 'part1a : Part1a']);
        assert.deepStrictEqual(texts(r.node('part1b').header), ['«variant part»', 'part1b : Part1b']);
        r.edge('composite-feature-membership', 'part1', 'part1a');
        r.edge('composite-feature-membership', 'part1', 'part1b');
    });
});

suite('Diagram notation conformance: Table 9 (Parts)', () => {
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

suite('Diagram notation conformance: Table 25 (Diagrams)', () => {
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
