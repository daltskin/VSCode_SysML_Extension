/**
 * View building rules of the document renderer that the notation fixtures do
 * not isolate: filter expressions, expose semantics, and specializations of
 * one general meeting in a single marker.
 */
import * as assert from 'assert';
import { DEFAULT_METRICS } from '../diagram/layout/metrics';
import { ModelIndex } from '../diagram/model/modelIndex';
import { FixedWidthMeasurer, lineText } from '../diagram/notation/text';
import { buildDiagramGraph, renderDiagram } from '../diagram/pipeline';
import { DEFAULT_NODE_OPTIONS, exposedElements } from '../diagram/views/common';
import { portDirection } from '../diagram/views/interconnectionView';
import { viewCatalog } from '../diagram/views/viewCatalog';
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

suite('Diagram model: binding connectors (7.13.3)', () => {
    test('a `bind a = b;` reported with its owner becomes a binding connection of that owner', () => {
        const owner = element('part', 'p', {
            symbolId: 'sym-p',
            children: [element('part', 'a'), element('part', 'b')],
        });
        const index = new ModelIndex({
            version: 1,
            elements: [element('package', 'P', { children: [owner] })],
            relationships: [
                { type: 'binding', language: 'sysml', source: 'a', target: 'b', ownerId: 'sym-p' },
                { type: 'binding', language: 'sysml', source: 'x', target: 'y', name: 'b1', ownerId: 'sym-unknown' },
            ],
        }, [undefined]);
        const bindings = index.connections.filter(c => c.kind === 'binding');
        assert.deepStrictEqual(bindings.map(b => [b.contextId, b.name, b.source, b.target]), [['P::p', '', 'a', 'b']],
            'a binding whose owner is not in the model is left out');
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

suite('Diagram views: standard views not drawn yet (9.2.20)', () => {
    const typed = (name: string, definition: string): SysMLElementDTO => element('view', name, {
        attributes: { exposeTargets: 'P::*' }, relationships: [typedBy(name, definition)],
    });
    const index = new ModelIndex({
        version: 1,
        elements: [element('package', 'P', {
            children: [
                element('part', 'pump'),
                typed('grid', 'StandardViewDefinitions::GridView'),
                typed('browser', 'StandardViewDefinitions::bv'),
                typed('geometry', 'StandardViewDefinitions::GeometryView'),
                typed('general', 'StandardViewDefinitions::GeneralView'),
            ],
        })],
    });
    const views = new Map(declaredViews(index).map(spec => [spec.name, spec]));

    test('are drawn as a General View, a BrowserView as its tree, and the frame says so', () => {
        const grid = views.get('grid');
        const browser = views.get('browser');
        assert.ok(grid && browser);
        assert.strictEqual(grid.kind, 'general');
        assert.strictEqual(grid.unsupportedView, 'GridView');
        assert.strictEqual(browser.unsupportedView, 'BrowserView', 'by its short name too');
        assert.strictEqual(browser.rendering, 'tree');
        assert.strictEqual(views.get('geometry')?.unsupportedView, 'GeometryView');
        const info = (name: string) => {
            const spec = views.get(name);
            assert.ok(spec);
            return buildDiagramGraph(index, spec, DEFAULT_NODE_OPTIONS).frame.infoTopRight.map(lineText);
        };
        assert.strictEqual(info('grid')[0], 'GridView is not drawn yet: shown as a General View');
        assert.strictEqual(info('browser')[0], 'BrowserView is not drawn yet: shown as a General View tree');
        assert.ok(!info('general').some(text => text.includes('not drawn yet')));
        assert.strictEqual(views.get('general')?.unsupportedView, undefined);
    });

    test('the Diagrams view names them for what they are', () => {
        const declared = viewCatalog(index).find(node => node.id === 'declared');
        const descriptions = new Map((declared?.children ?? []).map(node => [node.label, node.description]));
        assert.strictEqual(descriptions.get('grid'), 'GridView (as GeneralView)');
        assert.strictEqual(descriptions.get('general'), 'GeneralView');
    });
});
