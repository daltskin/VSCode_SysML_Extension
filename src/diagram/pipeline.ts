/**
 * The document renderer's pipeline: model → view graph → layout → scene → SVG.
 *
 *   buildDiagramGraph (extension host or tests) — needs only the model index
 *   renderDiagram (webview or tests)            — needs ELK, a text measurer, metrics
 */

import { layoutDiagram, type ElkLike, type LaidOutDiagram } from './layout/layout';
import type { LayoutMetrics } from './layout/metrics';
import { DEFAULT_METRICS } from './layout/metrics';
import type { ModelIndex } from './model/modelIndex';
import { buildScene, type Scene } from './notation/scene';
import type { TextMeasurer } from './notation/text';
import { renderSvg, type SvgOptions } from './render/svg';
import { DEFAULT_NODE_OPTIONS, type NodeOptions } from './views/common';
import { buildGeneralView } from './views/generalView';
import { buildInterconnectionView, type InterconnectionOptions } from './views/interconnectionView';
import type { DiagramGraph } from './views/graph';
import type { ViewSpec } from './views/viewSpec';

export interface GraphOptions extends NodeOptions, InterconnectionOptions {}

export function buildDiagramGraph(index: ModelIndex, view: ViewSpec, options: GraphOptions = DEFAULT_NODE_OPTIONS): DiagramGraph {
    switch (view.kind) {
        case 'interconnection':
            // `render asTreeDiagram` turns an interconnection view into a tree.
            if (view.rendering !== 'tree') return buildInterconnectionView(index, view, options);
            return buildGeneralView(index, view, options);
        // Action flow and state transition builders follow in a later phase;
        // until then those views use the general layout.
        default:
            return buildGeneralView(index, view, options);
    }
}

export interface RenderOptions {
    readonly elk: ElkLike;
    readonly measurer: TextMeasurer;
    readonly metrics?: LayoutMetrics;
    readonly lineJumps?: boolean;
    readonly svg?: SvgOptions;
}

export interface RenderResult {
    readonly layout: LaidOutDiagram;
    readonly scene: Scene;
    readonly svg: string;
}

export async function renderDiagram(graph: DiagramGraph, options: RenderOptions): Promise<RenderResult> {
    const metrics = options.metrics ?? DEFAULT_METRICS;
    const layout = await layoutDiagram(graph, { elk: options.elk, measurer: options.measurer, metrics, lineJumps: options.lineJumps });
    const scene = buildScene(layout, metrics);
    return { layout, scene, svg: renderSvg(scene, options.svg) };
}
