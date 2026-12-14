/**
 * `sysml.diagrams.qualifiedNames: short`: qualified names in diagram text are
 * drawn by their last segment, so deep package hierarchies keep diagrams compact.
 */
import * as assert from 'assert';
import { ModelIndex } from '../diagram/model/modelIndex';
import { shortenQualifiedNames } from '../diagram/notation/shortNames';
import { lineText, type TextLine } from '../diagram/notation/text';
import { buildDiagramGraph } from '../diagram/pipeline';
import type { DiagramGraph, GraphNode } from '../diagram/views/graph';
import { declaredViews } from '../diagram/views/viewSpec';
import type { SysMLElementDTO } from '../providers/sysmlModelTypes';

const RANGE = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

function element(type: string, name: string, extra: Partial<SysMLElementDTO> = {}): SysMLElementDTO {
    return { type, name, symbolId: `sym-${name}`, range: RANGE, children: [], relationships: [], attributes: {}, ...extra };
}

function allText(graph: DiagramGraph): string[] {
    const texts: string[] = [];
    const add = (lines: readonly TextLine[]): void => { texts.push(...lines.map(lineText)); };
    const visit = (node: GraphNode): void => {
        add(node.header);
        node.compartments.forEach(compartment => add(compartment.rows));
        node.children.forEach(visit);
        node.ports.forEach(port => add(port.label));
    };
    add(graph.frame.tab);
    graph.nodes.forEach(visit);
    graph.edges.forEach(edge => edge.labels.forEach(label => add(label.lines)));
    return texts;
}

suite('Diagram short names (sysml.diagrams.qualifiedNames)', () => {
    test('a qualified name becomes its last segment', () => {
        assert.strictEqual(shortenQualifiedNames('engine : Vehicles::Powertrain::Engine'), 'engine : Engine');
        assert.strictEqual(shortenQualifiedNames('A::B::\'Fuel Pump\''), '\'Fuel Pump\'');
        assert.strictEqual(shortenQualifiedNames('x : A::B::T, C::D::U [2]'), 'x : T, U [2]');
        assert.strictEqual(shortenQualifiedNames('A :: B :: C'), 'C');
    });

    test('feature chains, keywords, wildcards and strings are left alone', () => {
        assert.strictEqual(shortenQualifiedNames('connect a.b to c.d'), 'connect a.b to c.d');
        assert.strictEqual(shortenQualifiedNames('end ::> x'), 'end ::> x');
        assert.strictEqual(shortenQualifiedNames('P::Q::*'), 'Q::*');
        assert.strictEqual(shortenQualifiedNames('name = "A::B::C"'), 'name = "A::B::C"');
        assert.strictEqual(shortenQualifiedNames('Engine'), 'Engine');
    });

    const index = new ModelIndex({
        version: 1,
        elements: [
            element('package', 'Library', {
                children: [element('package', 'Powertrain', {
                    children: [element('part def', 'Engine'), element('part def', 'Motor', {
                        relationships: [{ type: 'specializes', source: 'Motor', target: 'Library::Powertrain::Engine' }],
                    })],
                })],
            }),
            element('package', 'Vehicles', {
                children: [
                    element('part def', 'Car', {
                        children: [element('part', 'engine', { relationships: [{ type: 'typing', source: 'engine', target: 'Library::Powertrain::Engine' }] })],
                    }),
                    element('view', 'overview', {
                        attributes: { exposeTargets: 'Vehicles::Car, Library::Powertrain::Motor' },
                        relationships: [{ type: 'typing', source: 'overview', target: 'StandardViewDefinitions::GeneralView' }],
                    }),
                ],
            }),
        ],
    });
    const view = declaredViews(index).find(spec => spec.name === 'overview');

    test('full keeps the qualified names, short drops the namespaces', () => {
        assert.ok(view, 'the view is declared');
        const full = allText(buildDiagramGraph(index, view, { showInherited: true, maxRows: 0, qualifiedNames: 'full' })).join('\n');
        const short = allText(buildDiagramGraph(index, view, { showInherited: true, maxRows: 0, qualifiedNames: 'short' })).join('\n');
        assert.match(full, /Library::Powertrain::/);
        assert.doesNotMatch(short, /Library::Powertrain::/);
        assert.match(short, /engine : Engine/);
        assert.match(short, /Motor/);
    });

    test('without the option the graph is unchanged', () => {
        assert.ok(view);
        const plain = buildDiagramGraph(index, view, { showInherited: true, maxRows: 0 });
        const full = buildDiagramGraph(index, view, { showInherited: true, maxRows: 0, qualifiedNames: 'full' });
        assert.deepStrictEqual(plain, full);
    });
});
