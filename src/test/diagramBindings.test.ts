/**
 * Bindings and connections whose ends are not drawn as nodes (Interconnection
 * View, Table 11 "Binding Connection", "Proxy Connection"), and declared views
 * that expose nothing. Fixture: src/test/fixtures/views/bindings.sysml.
 */

import * as assert from 'assert';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ModelIndex } from '../diagram/model/modelIndex';
import { lineText } from '../diagram/notation/text';
import { buildDiagramGraph } from '../diagram/pipeline';
import { DEFAULT_NODE_OPTIONS } from '../diagram/views/common';
import type { DiagramGraph, GraphNode } from '../diagram/views/graph';
import { automaticView, declaredViews } from '../diagram/views/viewSpec';

const FIXTURE = join(__dirname, '..', '..', 'src', 'test', 'fixtures', 'views', 'bindings.sysml.lsp.json');
const index = new ModelIndex(JSON.parse(readFileSync(FIXTURE, 'utf8')), [undefined]);
const S = 'Craft::Spacecraft';

function allNodes(nodes: readonly GraphNode[]): GraphNode[] {
    return nodes.flatMap(node => [node, ...allNodes(node.children)]);
}

function portsOf(graph: DiagramGraph): Map<string, string> {
    const ports = new Map<string, string>();
    const visit = (owner: string, list: GraphNode['ports']): void => {
        for (const port of list) {
            ports.set(port.id, owner);
            visit(owner, port.ports ?? []);
        }
    };
    for (const node of allNodes(graph.nodes)) visit(node.id, node.ports);
    return ports;
}

suite('Bindings and undrawn connection ends', () => {
    const view = automaticView(index, index.require(S), 'interconnection');
    assert.ok(view);
    const graph = buildDiagramGraph(index, view, DEFAULT_NODE_OPTIONS);
    const ports = portsOf(graph);

    test('a binding to an attribute of the part itself is drawn, to a proxy on that part', () => {
        const binding = graph.edges.find(edge => edge.production === 'binding-connection');
        assert.ok(binding, 'the binding is drawn');
        assert.strictEqual(binding.source, `${S}.payload.mass`);
        assert.strictEqual(binding.target, `${S}.payloadMassBudget`);
        assert.strictEqual(ports.get(binding.source), `${S}.payload`, '.mass is a proxy on payload');
        assert.strictEqual(ports.get(binding.target), S, '.payloadMassBudget is a proxy on Spacecraft');
        assert.deepStrictEqual(binding.labels.flatMap(label => label.lines.map(lineText)), ['=']);
    });

    test('no proxy is left without its connection, and parts below the shown depth stay unconnected', () => {
        const ends = new Set(graph.edges.flatMap(edge => [edge.source, edge.target]));
        const proxies = allNodes(graph.nodes).flatMap(node => node.ports).filter(port => port.production.startsWith('proxy'));
        for (const proxy of proxies) assert.ok(ends.has(proxy.id), `${proxy.id} has a connection`);
        assert.ok(!graph.edges.some(edge => ports.get(edge.source) !== undefined && ports.get(edge.source) === ports.get(edge.target)
            && edge.source.startsWith(`${S}.bus`)), 'core and cache inside bus.computer are not joined by a loop on a part');
    });
});

suite('Declared views that expose nothing', () => {
    const craftIv = declaredViews(index).find(view => view.name === 'craftIv');
    const busIv = declaredViews(index).find(view => view.name === 'busIv');

    test('show what they are declared in, as its automatic view of their kind does', () => {
        assert.ok(craftIv && busIv);
        assert.strictEqual(craftIv.kind, 'interconnection');
        assert.strictEqual(craftIv.implicitExposes, true);
        assert.deepStrictEqual(craftIv.exposes, automaticView(index, index.require(S), 'interconnection')?.exposes);
        const graph = buildDiagramGraph(index, craftIv, DEFAULT_NODE_OPTIONS);
        assert.ok(allNodes(graph.nodes).some(node => node.id === `${S}.payload`), 'Spacecraft is drawn with its parts');
        assert.ok(graph.edges.some(edge => edge.production === 'binding-connection'));
    });

    test('the frame lists only the exposes written in the model', () => {
        assert.ok(craftIv && busIv);
        const info = (view: typeof craftIv) => buildDiagramGraph(index, view, DEFAULT_NODE_OPTIONS).frame.infoTopRight.map(lineText);
        assert.deepStrictEqual(info(craftIv).filter(text => text.startsWith('expose')), []);
        assert.deepStrictEqual(info(busIv).filter(text => text.startsWith('expose')), ['expose Craft::Bus']);
        assert.ok(!busIv.implicitExposes);
    });
});
