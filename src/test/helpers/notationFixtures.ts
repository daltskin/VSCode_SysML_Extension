/**
 * Loads the notation conformance fixtures (src/test/fixtures/notation): the
 * SysML text of a row of a representative-notation table, and the language
 * server output captured for it by scripts/update-notation-fixtures.cjs.
 */

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { ModelIndex } from '../../diagram/model/modelIndex';
import { DEFAULT_METRICS } from '../../diagram/layout/metrics';
import type { ViewPositions } from '../../diagram/layout/positions';
import { FixedWidthMeasurer, lineText, type TextLine } from '../../diagram/notation/text';
import type { SceneEdgeInfo, SceneNodeInfo, ScenePortInfo } from '../../diagram/notation/scene';
import { buildDiagramGraph, renderDiagram, type RenderResult } from '../../diagram/pipeline';
import type { GraphOptions } from '../../diagram/pipeline';
import { DEFAULT_NODE_OPTIONS } from '../../diagram/views/common';
import type { DiagramGraph } from '../../diagram/views/graph';
import { declaredViews, type ViewSpec } from '../../diagram/views/viewSpec';

const ELK = require('elkjs/lib/elk.bundled.js');

export const FIXTURE_DIR = join(__dirname, '..', '..', '..', 'src', 'test', 'fixtures', 'notation');

export interface SpecRow {
    readonly table: string;
    readonly row: string;
    readonly page: string;
}

export interface Fixture {
    readonly name: string;
    readonly rows: readonly SpecRow[];
    readonly index: ModelIndex;
    readonly view: ViewSpec;
    /** Graph options from a `// view-options: {…}` line (e.g. a nesting depth). */
    readonly options: Partial<GraphOptions>;
}

export function fixtureNames(): string[] {
    return readdirSync(FIXTURE_DIR).filter(name => name.endsWith('.sysml')).map(name => name.replace(/\.sysml$/, '')).sort();
}

export function loadFixture(name: string): Fixture {
    const source = readFileSync(join(FIXTURE_DIR, `${name}.sysml`), 'utf8');
    const model = JSON.parse(readFileSync(join(FIXTURE_DIR, `${name}.sysml.lsp.json`), 'utf8'));
    const rows = source.split(/\r?\n/)
        // `p. ?`: the specification page has not been looked up yet.
        .map(text => /^\/\/ spec: (Table \d+) \| (.*) \| (p\. (?:\d+|\?))\s*$/.exec(text))
        .filter((match): match is RegExpExecArray => match !== null)
        .map(match => ({ table: match[1], row: match[2], page: match[3] }));
    const index = new ModelIndex(model, [undefined]);
    const [view] = declaredViews(index);
    if (!view) throw new Error(`Fixture ${name} declares no view`);
    const options = JSON.parse(/^\/\/ view-options: (.*)$/m.exec(source)?.[1] ?? '{}') as Partial<GraphOptions>;
    return { name, rows, index, view, options };
}

export interface Rendered extends RenderResult {
    readonly fixture: Fixture;
    readonly graph: DiagramGraph;
    node(name: string): SceneNodeInfo;
    edge(production: string, source: string, target: string): SceneEdgeInfo;
    port(name: string): ScenePortInfo;
}

const elk = new ELK();

export async function renderFixture(name: string, options: Partial<GraphOptions> = {}, positions?: ViewPositions): Promise<Rendered> {
    const fixture = loadFixture(name);
    const graph = buildDiagramGraph(fixture.index, fixture.view, { ...DEFAULT_NODE_OPTIONS, ...fixture.options, ...options });
    const result = await renderDiagram(graph, { elk, measurer: new FixedWidthMeasurer(12), metrics: DEFAULT_METRICS, positions });
    const byName = (id: string, name: string): boolean => id === name || id.endsWith(`::${name}`) || id.endsWith(`.${name}`);
    return {
        ...result,
        fixture,
        graph,
        node(nodeName: string): SceneNodeInfo {
            const found = result.scene.nodes.filter(node => byName(node.id, nodeName));
            if (found.length !== 1) throw new Error(`${name}: expected one node "${nodeName}", found ${found.length}: ${result.scene.nodes.map(n => n.id).join(', ')}`);
            return found[0];
        },
        edge(production: string, source: string, target: string): SceneEdgeInfo {
            const found = result.scene.edges.filter(edge => edge.production === production && byName(edge.source, source) && byName(edge.target, target));
            if (found.length !== 1) throw new Error(`${name}: expected one ${production} edge ${source} -> ${target}; edges: ${result.scene.edges.map(e => `${e.production} ${e.source}->${e.target}`).join('; ')}`);
            return found[0];
        },
        port(portName: string): ScenePortInfo {
            const found = result.scene.ports.filter(port => byName(port.id, portName));
            if (found.length !== 1) throw new Error(`${name}: expected one port "${portName}", found ${found.length}`);
            return found[0];
        },
    };
}

export function texts(lines: readonly TextLine[]): string[] {
    return lines.map(lineText);
}

/** Segments of a line rendered as keywords (bold in the themes). */
export function keywords(line: TextLine): string[] {
    return line.segments.filter(segment => segment.kind === 'kw').map(segment => segment.text.trim());
}

export function compartment(node: SceneNodeInfo, title: string): string[] {
    const found = node.compartments.find(c => c.title === title);
    if (!found) throw new Error(`Node ${node.id} has no "${title}" compartment; has: ${node.compartments.map(c => c.title).join(', ')}`);
    return texts(found.rows);
}
