/**
 * General View (8.2.3.5/8.2.3.6, Table 25 "Tree View"): exposed definitions and
 * usages as nodes with textual compartments, connected by the generic type
 * relationships of Table 4 and by feature membership edges.
 */

import type { ModelElement, ModelIndex, ModelRef } from '../model/modelIndex';
import type { Production } from '../notation/catalogue';
import type { LabelContext } from '../notation/labels';
import { line } from '../notation/text';
import { DEFAULT_NODE_OPTIONS, elementNode, exposedElements, viewFrame, type NodeOptions } from './common';
import type { DiagramGraph, GraphEdge, GraphNode } from './graph';
import type { ViewSpec } from './viewSpec';

export type GeneralViewOptions = NodeOptions;

export function buildGeneralView(
    index: ModelIndex, view: ViewSpec, options: GeneralViewOptions = DEFAULT_NODE_OPTIONS,
): DiagramGraph {
    const elements = exposedElements(index, view);
    const shown = new Set(elements.map(element => element.id));
    const context: LabelContext = { index, viewNamespaceId: view.namespaceId, shown };
    const edges: GraphEdge[] = [];
    // Features drawn as nodes or as «perform»/«exhibit» edges are left out of compartments.
    const omit = new Set(shown);
    const seen = new Set<string>();
    const addEdge = (
        production: Production, source: ModelElement, target: string | undefined, layoutReversed: boolean,
        labels: GraphEdge['labels'] = [],
    ): void => {
        if (!target || !shown.has(target) || target === source.id) return;
        const id = `${production}:${source.id}->${target}`;
        if (seen.has(id)) return;
        seen.add(id);
        edges.push({ id, production, source: source.id, target, labels, layoutReversed, classes: [] });
    };
    const refs = (production: Production, element: ModelElement, list: readonly ModelRef[]): void => {
        for (const ref of list) addEdge(production, element, ref.id, true);
    };

    for (const element of elements) {
        // Feature membership: owner ◆— owned (composite) or ◇— (reference).
        const owner = index.owner(element);
        if (owner && shown.has(owner.id) && index.isFeature(element)) {
            const production = element.isReference ? 'noncomposite-feature-membership' : 'composite-feature-membership';
            edges.push({
                id: `${production}:${owner.id}->${element.id}`, production, source: owner.id, target: element.id,
                labels: [], layoutReversed: false, classes: [],
            });
        }
        if (element.isDefinition) {
            refs('subclassification', element, element.specializes);
        } else {
            refs('definition', element, element.types);
            refs('subsetting', element, element.subsets);
            refs('reference-subsetting', element, element.references);
            refs('redefinition', element, element.redefines);
        }
        // «perform» / «exhibit» edges (Table 9): a performing feature not drawn
        // itself, referencing an action or state that is drawn.
        for (const feature of index.children(element.id)) {
            if (shown.has(feature.id)) continue;
            const edgeProduction = feature.kind === 'perform action' ? 'perform-edge'
                : feature.kind === 'exhibit state' ? 'exhibit-edge' : undefined;
            if (!edgeProduction) continue;
            const keyword = edgeProduction === 'perform-edge' ? '«perform»' : '«exhibit»';
            const targets = [...feature.references, ...feature.subsets];
            for (const ref of targets) {
                if (!ref.id || !shown.has(ref.id)) continue;
                addEdge(edgeProduction, element, ref.id, false, [{ placement: 'center', lines: [line('edge-label', keyword)] }]);
                omit.add(feature.id);
            }
        }
    }
    const nodes: GraphNode[] = elements.map(element => elementNode(index, element, context, options, omit));

    return {
        frame: viewFrame(index, view),
        layout: 'tree',
        nodes,
        edges,
    };
}
