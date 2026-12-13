/**
 * View building rules of the document renderer that the notation fixtures do
 * not isolate: filter expressions, expose semantics, and specializations of
 * one general meeting in a single marker.
 */
import * as assert from 'assert';
import { DEFAULT_METRICS } from '../diagram/layout/metrics';
import { ModelIndex } from '../diagram/model/modelIndex';
import { FixedWidthMeasurer } from '../diagram/notation/text';
import { buildDiagramGraph, renderDiagram } from '../diagram/pipeline';
import { bindingsInBody } from '../diagram/model/sourceBindings';
import { exposedElements } from '../diagram/views/common';
import { portDirection } from '../diagram/views/interconnectionView';
import { declaredViews, normalizeFilter, passesFilters } from '../diagram/views/viewSpec';
import type { SysMLElementDTO } from '../providers/sysmlModelTypes';
import type { ElkLike } from '../diagram/layout/layout';

const ELK = require('elkjs/lib/elk.bundled.js') as new () => ElkLike;

const RANGE = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

function element(type: string, name: string, extra: Partial<SysMLElementDTO> = {}): SysMLElementDTO {
    return { type, name, symbolId: `sym-${name}`, range: RANGE, children: [], relationships: [], attributes: {}, ...extra };
}

function typedBy(source: string, target: string): SysMLElementDTO['relationships'][number] {
    return { type: 'typing', source, target };
}

function view(name: string, exposes: string, filters?: string): SysMLElementDTO {
    return element('view', name, {
        attributes: { exposeTargets: exposes, ...(filters ? { viewFilters: filters } : {}) },
        relationships: [typedBy(name, 'StandardViewDefinitions::GeneralView')],
    });
}

suite('Diagram views: filter expressions (7.26.3)', () => {
    const index = new ModelIndex({
        version: 1,
        elements: [element('package', 'P', {
            children: [
                element('part', 'pump', { attributes: { metadataAnnotations: 'Safety' } }),
                element('part', 'tank'),
                element('attribute', 'mass'),
                element('part def', 'Pump'),
            ],
        })],
    });
    const get = (name: string) => index.require(`P::${name}`);

    test('spaces removed by the language server are restored around operators', () => {
        assert.strictEqual(normalizeFilter('@SysML::PartUsageor@SysML::ConnectionUsage'), '@SysML::PartUsage or @SysML::ConnectionUsage');
        assert.strictEqual(normalizeFilter('@Sensoror@Actuator'), '@Sensor or @Actuator');
        assert.strictEqual(normalizeFilter('not@Safety'), 'not @Safety');
        assert.strictEqual(normalizeFilter('@SysML::PartUsage and not @Safety'), '@SysML::PartUsage and not @Safety');
    });

    test('metaclass and metadata terms combine with or, and, not', () => {
        assert.ok(passesFilters(get('pump'), ['@SysML::PartUsage']));
        assert.ok(!passesFilters(get('Pump'), ['@SysML::PartUsage']));
        assert.ok(passesFilters(get('Pump'), ['@SysML::PartDefinition']));
        assert.ok(passesFilters(get('mass'), ['@SysML::PartUsage or @SysML::AttributeUsage']));
        assert.ok(passesFilters(get('pump'), ['@SysML::PartUsage and @Safety']));
        assert.ok(!passesFilters(get('tank'), ['@SysML::PartUsage and @Safety']));
        assert.ok(passesFilters(get('tank'), ['@SysML::PartUsage and not @Safety']));
        assert.ok(passesFilters(get('tank'), ['@SysML::PartUsageand(not@Safety)']), 'stripped form with parentheses');
        assert.ok(!passesFilters(get('pump'), ['@SysML::PartUsage', 'not @Safety']), 'every filter must pass');
    });

    test('an expression that cannot be evaluated lets elements pass', () => {
        assert.ok(passesFilters(get('tank'), ['istype(SysML::PartUsage)']));
    });
});

suite('Diagram views: expose (7.26.3, KerML recursive imports)', () => {
    const model = (exposes: string): ModelIndex => new ModelIndex({
        version: 1,
        elements: [element('package', 'P', {
            children: [
                element('part', 'vehicle', { children: [element('part', 'engine', { children: [element('part', 'piston')] })] }),
                view('v', exposes),
            ],
        })],
    });
    const names = (exposes: string): string[] => {
        const index = model(exposes);
        return exposedElements(index, declaredViews(index)[0]).map(e => e.name);
    };

    test('X::** exposes X and all its members', () => {
        assert.deepStrictEqual(names('vehicle::**'), ['vehicle', 'engine', 'piston']);
    });

    test('X::*::** exposes the members of X recursively, not X', () => {
        assert.deepStrictEqual(names('vehicle::*::**'), ['engine', 'piston']);
    });

    test('X::* exposes the direct members of X', () => {
        assert.deepStrictEqual(names('vehicle::*'), ['engine']);
    });
});

suite('Diagram views: specializations of one general share its marker', () => {
    test('typing edges to one definition meet at a single triangle', async () => {
        const index = new ModelIndex({
            version: 1,
            elements: [element('package', 'P', {
                children: [
                    element('part def', 'Engine'),
                    element('part', 'a', { relationships: [typedBy('a', 'Engine')] }),
                    element('part', 'b', { relationships: [typedBy('b', 'Engine')] }),
                    element('part', 'c', { relationships: [typedBy('c', 'Engine')] }),
                    view('v', 'P::*'),
                ],
            })],
        });
        const graph = buildDiagramGraph(index, declaredViews(index)[0]);
        const result = await renderDiagram(graph, { elk: new ELK(), measurer: new FixedWidthMeasurer(12), metrics: DEFAULT_METRICS });
        const edges = result.scene.edges.filter(edge => edge.production === 'definition');
        assert.strictEqual(edges.length, 3);
        const ends = edges.map(edge => edge.points[edge.points.length - 1]);
        for (const end of ends) {
            assert.ok(Math.abs(end.x - ends[0].x) < 0.5 && Math.abs(end.y - ends[0].y) < 0.5, 'all edges end at one point');
        }
        const markers = result.svg.match(/sysml-marker--triangle-hollow-dots2/g) ?? [];
        assert.strictEqual(markers.length, 1, 'the triangle is drawn once');
    });
});

suite('Diagram model: binding connectors read from the source (7.13.3)', () => {
    const range = (startLine: number, endLine: number, endCharacter = 1) => ({ start: { line: startLine, character: 0 }, end: { line: endLine, character: endCharacter } });

    test('bind statements in the body, not in child elements or comments', () => {
        const text = [
            'part p {',                      // 0
            '    part a { bind x = y; }',    // 1  child: excluded
            '    bind a.p1 = b . p2;',        // 2
            '    // bind no = comment;',     // 3
            '    /* bind nor = this; */',    // 4
            '    binding b1 : B bind c = d;', // 5
            '}',                             // 6
        ].join('\n');
        const found = bindingsInBody(text, range(0, 6), [range(1, 1, 26)]);
        assert.deepStrictEqual(found, [
            { source: 'a.p1', target: 'b.p2', line: 2 },
            { name: 'b1', source: 'c', target: 'd', line: 5 },
        ]);
    });

    test('a declaration without a body has no bindings', () => {
        assert.deepStrictEqual(bindingsInBody('part p : P;', range(0, 0, 11), []), []);
    });

    test('the model index adds them as binding connections of their owner', () => {
        const text = 'package P {\n    part p {\n        part a;\n        part b;\n        bind a = b;\n    }\n}';
        const index = new ModelIndex({
            version: 1,
            elements: [element('package', 'P', {
                range: range(0, 6),
                children: [element('part', 'p', {
                    range: { start: { line: 1, character: 4 }, end: { line: 5, character: 5 } },
                    children: [
                        element('part', 'a', { range: { start: { line: 2, character: 8 }, end: { line: 2, character: 15 } } }),
                        element('part', 'b', { range: { start: { line: 3, character: 8 }, end: { line: 3, character: 15 } } }),
                    ],
                })],
            })],
        }, [undefined], [text]);
        const bindings = index.connections.filter(c => c.kind === 'binding');
        assert.deepStrictEqual(bindings.map(b => [b.contextId, b.source, b.target]), [['P::p', 'a', 'b']]);
    });
});

suite('Diagram views: port direction glyph (Table 9 "Part with Ports")', () => {
    const index = new ModelIndex({
        version: 1,
        elements: [element('package', 'P', {
            children: [
                element('port def', 'In', { children: [element('item', 'x', { attributes: { direction: 'in' } })] }),
                element('port def', 'Both', { children: [element('item', 'x', { attributes: { direction: 'in' } }), element('item', 'y', { attributes: { direction: 'out' } })] }),
                element('port', 'plain', { relationships: [typedBy('plain', 'In')] }),
                element('port', 'conj', { relationships: [typedBy('conj', '~In')] }),
                element('port', 'both', { relationships: [typedBy('both', 'Both')] }),
                element('port', 'own', { attributes: { direction: 'out' } }),
            ],
        })],
    });
    const direction = (name: string) => portDirection(index, index.require(`P::${name}`));

    test('from the directed features of the port definition, reversed when conjugated', () => {
        assert.strictEqual(direction('plain'), 'in');
        assert.strictEqual(direction('conj'), 'out');
        assert.strictEqual(direction('both'), 'inout');
        assert.strictEqual(direction('own'), 'out', 'a port\'s own direction wins');
    });
});
