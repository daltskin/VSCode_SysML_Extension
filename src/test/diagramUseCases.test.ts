/**
 * Use cases in a General View (8.2.3.25) with their subject and actors
 * (8.2.3.21): use cases are rectangles like other behaviours, an actor is a
 * stick figure with its name below, the subject a «subject» usage, each
 * joined to its use case by a plain line; an included use case is an
 * «include» arrow. Fixture: src/test/fixtures/views/use-cases.sysml.
 */

import * as assert from 'assert';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ModelIndex } from '../diagram/model/modelIndex';
import { DEFAULT_METRICS } from '../diagram/layout/metrics';
import { CATALOGUE } from '../diagram/notation/catalogue';
import { FixedWidthMeasurer, lineText } from '../diagram/notation/text';
import { buildDiagramGraph, renderDiagram } from '../diagram/pipeline';
import { DEFAULT_NODE_OPTIONS } from '../diagram/views/common';
import type { DiagramGraph } from '../diagram/views/graph';
import { declaredViews } from '../diagram/views/viewSpec';

const ELK = require('elkjs/lib/elk.bundled.js');

const FIXTURE = join(__dirname, '..', '..', 'src', 'test', 'fixtures', 'views', 'use-cases.sysml.lsp.json');
const index = new ModelIndex(JSON.parse(readFileSync(FIXTURE, 'utf8')), [undefined]);
const P = 'UseCases';

function graph(): DiagramGraph {
    const [view] = declaredViews(index);
    assert.ok(view);
    return buildDiagramGraph(index, view, DEFAULT_NODE_OPTIONS);
}

suite('Use cases, subject and actors (8.2.3.25, 8.2.3.21)', () => {
    test('a use case definition is a square-cornered rectangle, as other definitions', () => {
        const node = graph().nodes.find(n => n.id === `${P}::Drive`);
        assert.strictEqual(node?.production, 'use-case-def');
        assert.deepStrictEqual(node?.header.map(lineText), ['«use case def»', 'Drive']);
        const notation = CATALOGUE['use-case'];
        assert.strictEqual(notation.shape, 'rect', 'a use case is not an ellipse in SysML v2');
        assert.strictEqual(notation.corner, 'rounded');
    });

    test('an actor is a stick figure named without keyword; the subject is «subject»', () => {
        const nodes = graph().nodes;
        const driver = nodes.find(n => n.id === `${P}::Drive::driver`);
        assert.strictEqual(driver?.production, 'actor');
        assert.deepStrictEqual(driver?.header.map(lineText), ['driver : Person']);
        assert.deepStrictEqual(driver?.compartments, []);
        const subject = nodes.find(n => n.id === `${P}::Drive::vehicle`);
        assert.strictEqual(subject?.production, 'subject');
        assert.deepStrictEqual(subject?.header.map(lineText), ['«subject»', 'vehicle : Vehicle']);
    });

    test('subject and actors hang on plain lines, not membership diamonds', () => {
        const edges = graph().edges.filter(edge => edge.source === `${P}::Drive`);
        const links = edges.filter(edge => edge.production === 'distinguished-parameter-link').map(edge => edge.target).sort();
        assert.deepStrictEqual(links, [`${P}::Drive::driver`, `${P}::Drive::passenger`, `${P}::Drive::vehicle`]);
        assert.ok(!edges.some(edge => /feature-membership/.test(edge.production) && links.includes(edge.target)));
        const notation = CATALOGUE['distinguished-parameter-link'];
        assert.deepStrictEqual([notation.line, notation.sourceMarker, notation.targetMarker], ['solid', 'none', 'none']);
    });

    test('an included use case is an «include» arrow to the use case it includes', () => {
        const g = graph();
        assert.ok(!g.nodes.some(n => n.id === `${P}::Drive::start`), 'the include usage is the arrow, not a node');
        const include = g.edges.find(edge => edge.production === 'include-use-case-relationship');
        assert.strictEqual(include?.source, `${P}::Drive`);
        assert.strictEqual(include?.target, `${P}::StartEngine`);
        assert.deepStrictEqual(include?.labels.map(label => label.lines.map(lineText).join()), ['«include»']);
        const notation = CATALOGUE['include-use-case-relationship'];
        assert.deepStrictEqual([notation.line, notation.targetMarker], ['solid', 'arrow-open']);
    });

    test('the actor figure is drawn with its name below it', async () => {
        const { layout, svg } = await renderDiagram(graph(), { elk: new ELK(), measurer: new FixedWidthMeasurer(), metrics: DEFAULT_METRICS });
        const driver = layout.nodes.find(node => node.node.id === `${P}::Drive::driver`);
        assert.ok(driver?.label, 'an actor has its name as a label');
        assert.ok(driver.label.box.y >= driver.box.y + driver.box.height - 1, 'below the figure');
        assert.match(svg, /class="sysml-actor-figure"/);
        assert.match(svg, /class="sysml-node sysml-symbol sysml-actor/);
    });
});
