/**
 * Sequence View (StandardViewDefinitions::SequenceView; graphical BNF
 * 8.2.3.9 `sequence-view`): lifelines with their heads along the top, events
 * as proxies on them, messages from top to bottom in order, successions
 * between events. Fixture: src/test/fixtures/views/sequence.sysml.
 */

import * as assert from 'assert';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ModelIndex } from '../diagram/model/modelIndex';
import { DEFAULT_METRICS } from '../diagram/layout/metrics';
import { FixedWidthMeasurer, lineText } from '../diagram/notation/text';
import { buildDiagramGraph, renderDiagram, type RenderResult } from '../diagram/pipeline';
import { DEFAULT_NODE_OPTIONS } from '../diagram/views/common';
import { viewCatalog, type CatalogNode } from '../diagram/views/viewCatalog';
import { automaticView, declaredViews, parseViewId, sequenceViewable } from '../diagram/views/viewSpec';

const ELK = require('elkjs/lib/elk.bundled.js');

const FIXTURE = join(__dirname, '..', '..', 'src', 'test', 'fixtures', 'views', 'sequence.sysml.lsp.json');
const index = new ModelIndex(JSON.parse(readFileSync(FIXTURE, 'utf8')), [undefined]);
const view = declaredViews(index).find(v => v.name === 'handshake');
const C = 'Seq::Handshake';

async function render(): Promise<RenderResult> {
    assert.ok(view);
    const graph = buildDiagramGraph(index, view, DEFAULT_NODE_OPTIONS);
    return renderDiagram(graph, { elk: new ELK(), measurer: new FixedWidthMeasurer(), metrics: DEFAULT_METRICS });
}

suite('Sequence View (8.2.3.9)', () => {
    test('a view typed SequenceView is a sequence view', () => {
        assert.ok(view);
        assert.strictEqual(view.kind, 'sequence');
    });

    test('an element that owns messages has an automatic sequence view beside its standard view', () => {
        const handshake = index.require(C);
        assert.ok(sequenceViewable(index, handshake));
        assert.ok(!sequenceViewable(index, index.require('Seq::Client')));
        const auto = automaticView(index, handshake, 'sequence');
        assert.strictEqual(auto?.id, `auto:sequence:${C}`);
        assert.strictEqual(parseViewId(index, `auto:sequence:${C}`)?.kind, 'sequence');
        assert.strictEqual(parseViewId(index, 'auto:sequence:Seq::Client'), undefined);
        const all: CatalogNode[] = [];
        const walk = (node: CatalogNode): void => { all.push(node); node.children.forEach(walk); };
        viewCatalog(index).forEach(walk);
        assert.ok(all.some(node => node.viewId === `auto:sequence:${C}` && node.viewKind === 'sequence'), 'the Diagrams tree lists it');
    });

    test('the occurrences are lifelines in model order, events on them as proxies', () => {
        assert.ok(view);
        const graph = buildDiagramGraph(index, view, DEFAULT_NODE_OPTIONS);
        assert.strictEqual(graph.layout, 'sequence');
        assert.deepStrictEqual(graph.nodes.map(node => node.id), [`${C}.client`, `${C}.server`, `${C}.logger`]);
        assert.ok(graph.nodes.every(node => node.production === 'lifeline'));
        assert.deepStrictEqual(graph.nodes[0].header.map(lineText), ['«part»', 'client : Client']);
        assert.deepStrictEqual(graph.nodes[0].ports.map(port => [port.production, port.label.map(lineText).join('')]).sort(),
            [['sq-proxy', 'receiveResponse'], ['sq-proxy', 'sendRequest']]);
        assert.strictEqual(graph.nodes[2].ports.length, 0, 'a message to the lifeline itself needs no event');
    });

    test('messages follow the successions between their events, else model order', () => {
        assert.ok(view);
        const graph = buildDiagramGraph(index, view, DEFAULT_NODE_OPTIONS);
        const messages = graph.edges.filter(edge => edge.production === 'message');
        // `response` is written first, but its event follows `request`'s by `first server.receiveRequest then server.sendResponse`.
        assert.deepStrictEqual(messages.map(edge => edge.labels.map(l => l.lines.map(lineText).join('/')).join()),
            ['request of Request', 'response of Response', 'audit', 'retry']);
        assert.deepStrictEqual(messages.map(edge => [edge.source, edge.target]), [
            [`${C}.client.sendRequest`, `${C}.server.receiveRequest`],
            [`${C}.server.sendResponse`, `${C}.client.receiveResponse`],
            [`${C}.server`, `${C}.logger`],
            [`${C}.client`, `${C}.client`],
        ]);
        const successions = graph.edges.filter(edge => edge.production === 'sq-succession');
        assert.deepStrictEqual(successions.map(edge => [edge.source, edge.target]), [
            [`${C}.client.sendRequest`, `${C}.client.receiveResponse`],
            [`${C}.server.receiveRequest`, `${C}.server.sendResponse`],
        ]);
    });

    test('layout: heads along the top, one row per message, top to bottom, between the lifelines', async () => {
        const { layout, scene } = await render();
        const lifelines = layout.nodes;
        const tops = new Set(lifelines.map(node => node.box.y));
        assert.strictEqual(tops.size, 1, 'heads are top-aligned');
        for (let i = 1; i < lifelines.length; i++) {
            assert.ok(lifelines[i].box.x > lifelines[i - 1].box.x + lifelines[i - 1].box.width, 'lifelines side by side, apart');
        }
        const centre = (id: string): number => {
            const node = lifelines.find(n => n.node.id === id);
            assert.ok(node);
            return node.box.x + node.box.width / 2;
        };
        const messages = layout.edges.filter(edge => edge.edge.production === 'message');
        const rows = messages.map(edge => edge.points[0].y);
        for (let i = 1; i < rows.length; i++) assert.ok(rows[i] > rows[i - 1], 'each message below the one before');
        const headBottom = Math.max(...lifelines.map(node => node.box.y + node.measure.height));
        assert.ok(rows[0] > headBottom, 'messages start below the heads');
        for (const edge of messages.slice(0, 3)) {
            assert.strictEqual(edge.points.length, 2);
            assert.strictEqual(edge.points[0].y, edge.points[1].y, `${edge.edge.id} is horizontal`);
        }
        // `audit` runs from the server's line to the logger's.
        const audit = messages[2];
        assert.strictEqual(audit.points[0].x, centre(`${C}.server`));
        assert.strictEqual(audit.points[1].x, centre(`${C}.logger`));
        // `retry` loops back to its own lifeline, on the right.
        const retry = messages[3];
        assert.strictEqual(retry.points[0].x, centre(`${C}.client`));
        assert.ok(retry.points[1].x > centre(`${C}.client`));
        assert.strictEqual(retry.points[3].x, centre(`${C}.client`));
        // Events sit on their lifeline, at their message's row.
        for (const node of lifelines) {
            for (const port of node.ports) {
                assert.strictEqual(port.box.x + port.box.width / 2, node.box.x + node.box.width / 2, `${port.port.id} on its lifeline`);
            }
        }
        const sendRequest = lifelines[0].ports.find(port => port.port.id.endsWith('sendRequest'));
        assert.strictEqual(sendRequest && sendRequest.box.y + sendRequest.box.height / 2, rows[0]);
        // Lifelines run below the last message.
        for (const node of lifelines) assert.ok(node.box.y + node.box.height > rows[rows.length - 1] + 18);
        // Labels do not overlap one another.
        const boxes = [
            ...layout.edges.flatMap(edge => edge.labels.map(label => label.box)),
            ...lifelines.flatMap(node => node.ports.flatMap(port => port.label ? [port.label.box] : [])),
        ];
        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                const a = boxes[i];
                const b = boxes[j];
                const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
                assert.ok(!overlap, `labels ${i} and ${j} overlap`);
            }
        }
        assert.ok(scene.width > 0);
    });

    test('notation: dashed lifelines, solid messages and dashed successions with open arrows', async () => {
        const { svg } = await render();
        assert.match(svg, /class="sysml-node sysml-lifeline[^"]*"/);
        assert.match(svg, /<path[^>]*stroke-dasharray="[^"]+"[^>]*class="sysml-lifeline-line"|<path[^>]*class="sysml-lifeline-line"[^>]*stroke-dasharray/);
        assert.match(svg, /class="sysml-port sysml-sq-proxy/);
        const message = /<g class="sysml-edge sysml-edge--message[^>]*>([\s\S]*?)<\/g>/.exec(svg);
        assert.ok(message, 'a message is drawn');
        assert.ok(!/class="sysml-edge-line"[^>]*stroke-dasharray|stroke-dasharray[^>]*class="sysml-edge-line"/.test(message[1]), 'a message line is solid');
        assert.match(svg, /class="sysml-edge sysml-edge--sq-succession/);
    });

    test('the same model lays out the same', async () => {
        const a = await render();
        const b = await render();
        assert.strictEqual(a.svg, b.svg);
    });
});
