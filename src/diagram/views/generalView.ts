/**
 * General View (8.2.3.5/8.2.3.6, Table 25). Exposed definitions and usages as
 * nodes, connected by the generic type relationships of Table 4, feature
 * membership edges and connections (Table 11). Two renderings:
 *
 * - tree (default, Table 25 "Tree View"): every exposed element is a node of
 *   its own; owned features hang below their owner on ◆ membership edges.
 * - nested (`render asInterconnectionDiagram`, Table 25 "Nested View"): owned
 *   features are drawn inside their owner's graphical compartment.
 *
 * View usages nested in the view are drawn as framed views of their own
 * (Table 25 "General View").
 */

import type { ModelElement, ModelIndex, ModelRef } from '../model/modelIndex';
import type { Production } from '../notation/catalogue';
import type { LabelContext } from '../notation/labels';
import { line } from '../notation/text';
import { connectionLabels, connectionProduction, DEFAULT_NODE_OPTIONS, definitionEnds, elementNode, exposedConnections, exposedElements, isDirectedDefinition, semanticClasses, viewFrame, type NodeOptions } from './common';
import type { DiagramGraph, EdgeLabel, GraphEdge, GraphNode } from '../core/graph';
import { viewSpecOf, type ViewSpec } from './viewSpec';

export type GeneralViewOptions = NodeOptions;

export type GeneralViewStyle = 'tree' | 'nested';

/** The rendering of a general view: nested for `asInterconnectionDiagram` and interconnection views. */
export function generalViewStyle(view: ViewSpec): GeneralViewStyle {
    return view.rendering === 'nested' || (view.kind === 'interconnection' && view.rendering !== 'tree') ? 'nested' : 'tree';
}

export function buildGeneralView(
    index: ModelIndex, view: ViewSpec, options: GeneralViewOptions = DEFAULT_NODE_OPTIONS,
): DiagramGraph {
    const style = generalViewStyle(view);
    const edges: GraphEdge[] = [];
    const nodes = buildScope(index, view, options, style, '', edges);
    return { frame: viewFrame(index, view), layout: style, nodes, edges };
}

/** Kinds of the distinguished parameters of a case or requirement (8.2.3.21). */
const DISTINGUISHED: ReadonlySet<string> = new Set(['actor', 'subject', 'stakeholder']);

/** Generalization edges whose markers merge at a shared general (Table 4). */
const MERGED: ReadonlySet<Production> = new Set(['subclassification', 'definition', 'subsetting', 'reference-subsetting', 'redefinition']);


/**
 * Nodes and edges of one view: the diagram itself, or a view nested in it.
 * Node ids get `prefix` so that an element shown in two nested views has two
 * nodes; edges are only drawn within one view.
 */
function buildScope(
    index: ModelIndex, view: ViewSpec, options: NodeOptions, style: GeneralViewStyle, prefix: string, edges: GraphEdge[],
): GraphNode[] {
    const exposed = exposedElements(index, view);
    // `include use case u : U;` inside a use case whose owner and target are both drawn is an
    // «include» arrow from the owner to U (8.2.3.25 include-use-case-relationship), not a node.
    const exposedIds = new Set(exposed.map(element => element.id));
    const includeTarget = (element: ModelElement): string | undefined => {
        if (element.kind !== 'include use case' || !element.ownerId || !exposedIds.has(element.ownerId)) return undefined;
        return [...element.types, ...element.subsets, ...element.references].map(ref => ref.id).find(id => !!id && exposedIds.has(id));
    };
    const includes = exposed.filter(element => includeTarget(element));
    // A connection definition whose ends' definitions are all drawn is a line between them
    // (binary) or a dot with a segment to each (n-ary), not a node (Table 11, pp. 65-66).
    const endTypes = (definition: ModelElement): string[] | undefined => {
        if (!/^(connection|interface|allocation) def$/.test(definition.kind)) return undefined;
        const ends = definitionEnds(index, definition);
        const types = ends.map(end => index.definitionsOf(end)[0]?.id);
        return ends.length >= 2 && types.every(id => !!id && exposedIds.has(id) && id !== definition.id) ? types as string[] : undefined;
    };
    const graphicalDefs = exposed.filter(element => endTypes(element));
    const elements = exposed.filter(element => !includes.includes(element) && !graphicalDefs.includes(element));
    const shown = new Set(elements.map(element => element.id));
    const nodeId = (elementId: string): string => `${prefix}${elementId}`;
    const exposedNamespaces = new Set(view.exposes.filter(e => e.mode !== 'element' && e.targetId).map(e => e.targetId as string));
    const context: LabelContext = { index, viewNamespaceId: view.namespaceId, shown, exposedNamespaces };

    // Nested style: each element sits inside its nearest shown ancestor.
    const parentOf = new Map<string, string>();
    if (style === 'nested') {
        for (const element of elements) {
            for (let owner = index.owner(element); owner; owner = index.owner(owner)) {
                if (shown.has(owner.id)) {
                    parentOf.set(element.id, owner.id);
                    break;
                }
            }
        }
    }
    const isAncestor = (ancestor: string, id: string): boolean => {
        for (let current = parentOf.get(id); current; current = parentOf.get(current)) if (current === ancestor) return true;
        return false;
    };

    // Features drawn as nodes or edges are left out of compartments.
    const omit = new Set(shown);
    const seen = new Set<string>();
    const extraNodes: GraphNode[] = [];
    const addEdge = (
        production: Production, source: string, target: string | undefined, layoutReversed: boolean,
        extra: { labels?: EdgeLabel[]; elementId?: string; merge?: boolean; overlay?: boolean } = {},
    ): boolean => {
        if (!target || !shown.has(source) || !shown.has(target) || target === source) return false;
        if (isAncestor(source, target) || isAncestor(target, source)) return false;
        const id = `${prefix}${production}:${source}->${target}${extra.elementId ? `#${extra.elementId}` : ''}`;
        if (seen.has(id)) return false;
        seen.add(id);
        edges.push({
            id, production, source: nodeId(source), target: nodeId(target), labels: extra.labels ?? [], layoutReversed,
            classes: [], ...(extra.elementId ? { elementId: extra.elementId } : {}),
            ...(extra.merge ? { targetGroup: `${prefix}${production}>${target}` } : {}),
            ...(extra.overlay ? { overlay: true } : {}),
        });
        return true;
    };
    const refs = (production: Production, element: ModelElement, list: readonly ModelRef[]): void => {
        for (const ref of list) addEdge(production, element.id, ref.id, true, { merge: MERGED.has(production) });
    };

    for (const element of elements) {
        // Feature membership: owner ◆— owned (composite) or ◇— (reference). Nesting shows it in nested style.
        const owner = index.owner(element);
        if (style === 'tree' && owner && shown.has(owner.id) && index.isFeature(element)) {
            // A case's subject, actors and stakeholders hang on a plain line (8.2.3.21 distinguished-parameter-link).
            const production: Production = DISTINGUISHED.has(element.kind) ? 'distinguished-parameter-link'
                : element.isReference ? 'noncomposite-feature-membership' : 'composite-feature-membership';
            addEdge(production, owner.id, element.id, false);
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
            const production = feature.kind === 'perform action' ? 'perform-edge'
                : feature.kind === 'exhibit state' ? 'exhibit-edge' : undefined;
            if (!production) continue;
            const keyword = production === 'perform-edge' ? '«perform»' : '«exhibit»';
            for (const ref of [...feature.references, ...feature.subsets]) {
                const labels = [{ placement: 'center' as const, lines: [line('edge-label', keyword)] }];
                if (addEdge(production, element.id, ref.id, false, { labels })) omit.add(feature.id);
            }
        }
    }

    for (const include of includes) {
        const labels = [{ placement: 'center' as const, lines: [line('edge-label', '«include»')] }];
        if (include.ownerId && addEdge('include-use-case-relationship', include.ownerId, includeTarget(include), false, { labels, elementId: include.id })) {
            omit.add(include.id);
        }
    }

    for (const definition of graphicalDefs) {
        const ends = definitionEnds(index, definition);
        const types = endTypes(definition) as string[];
        const endLabel = (end: ModelElement, placement: 'source' | 'target'): EdgeLabel[] => {
            const lines = [...(end.name ? [line('edge-label', end.name)] : []), ...(end.multiplicity ? [line('edge-label', end.multiplicity)] : [])];
            return lines.length ? [{ placement, lines }] : [];
        };
        const name = definition.name ? [line('edge-label', definition.name)] : [];
        if (ends.length === 2) {
            const production: Production = isDirectedDefinition(index, definition) ? 'connection-def-graphical-directed' : 'connection-def-graphical';
            addEdge(production, types[0], types[1], false, {
                elementId: definition.id,
                labels: [...(name.length ? [{ placement: 'center' as const, lines: name }] : []), ...endLabel(ends[0], 'source'), ...endLabel(ends[1], 'target')],
            });
            continue;
        }
        // n-ary-connection-def: the dot, labelled with the definition's name, and a segment to each end's definition.
        const dotId = nodeId(`${definition.id}#dot`);
        extraNodes.push({
            id: dotId, production: 'n-ary-def-connection-dot', elementId: definition.id, header: name,
            compartments: [], children: [], ports: [], classes: semanticClasses(definition).filter(c => c.startsWith('sysml-meta-')),
        });
        ends.forEach((end, i) => edges.push({
            id: `${prefix}n-ary-def-segment:${definition.id}#${i}`, production: 'n-ary-def-segment', elementId: definition.id,
            source: dotId, target: nodeId(types[i]), labels: endLabel(end, 'target'), layoutReversed: i % 2 === 1, classes: [],
        }));
    }

    // Connections between shown elements (Table 11): an edge from the deepest
    // shown element on each end's feature path.
    const exposedConnectionIds = exposedConnections(index, view);
    for (const connection of index.connections) {
        const production = connectionProduction(index, connection);
        if (!production) continue;
        // N-ary connections are drawn in interconnection views (a dot with segments), not between tree nodes.
        if (connection.ends) continue;
        // An allocation is a relationship between what it allocates: drawn whenever both are (Table 13).
        if (connection.kind !== 'allocation' && connection.elementId && !exposedConnectionIds.has(connection.elementId)) continue;
        if (connection.elementId && shown.has(connection.elementId)) continue;
        const source = shownEnd(index, connection.source, connection.contextId, shown);
        const target = shownEnd(index, connection.target, connection.contextId, shown);
        if (!source || !target) continue;
        const element = index.get(connection.elementId);
        const labels = connectionLabels(element, connection, production);
        // In a tree, connections are drawn over the composition hierarchy without reshaping it.
        const overlay = style === 'tree';
        if (addEdge(production, source, target, false, { labels, elementId: connection.elementId, overlay }) && element) omit.add(element.id);
    }

    const build = (element: ModelElement): GraphNode => {
        const node = elementNode(index, element, context, options, omit, nodeId(element.id));
        if (style === 'tree') return node;
        // A node with a graphical compartment shows only its name compartment
        // above it (Table 25 "Nested View"); a leaf keeps its textual compartments.
        const children = elements.filter(child => parentOf.get(child.id) === element.id).map(build);
        return children.length ? { ...node, compartments: [], children } : node;
    };
    const nodes = [...elements.filter(element => !parentOf.has(element.id)).map(build), ...extraNodes];

    // Views nested in this view: framed views of their own (Table 25 "General View").
    const viewElement = index.get(view.elementId);
    for (const nested of viewElement ? index.children(viewElement.id).filter(child => child.kind === 'view') : []) {
        const spec = viewSpecOf(index, nested);
        const frame = viewFrame(index, spec);
        nodes.push({
            id: nodeId(nested.id),
            production: 'framed-view',
            elementId: nested.id,
            header: frame.tab,
            compartments: [],
            children: buildScope(index, spec, options, generalViewStyle(spec) === 'nested' ? 'nested' : style, `${nodeId(nested.id)}/`, edges),
            ports: [],
            classes: ['sysml-view'],
        });
    }
    return nodes;
}

/** The deepest element on a connection end's feature path that is drawn. */
function shownEnd(index: ModelIndex, path: string, contextId: string, shown: ReadonlySet<string>): string | undefined {
    const chain = index.resolvePath(path, contextId) ?? [];
    for (let i = chain.length - 1; i >= 0; i--) {
        if (shown.has(chain[i].id)) return chain[i].id;
        // `allocate part1.action1 to …` where action1 is `perform action1;`: the action it performs (Table 13).
        const performed = /^(perform action|exhibit state)$/.test(chain[i].kind)
            ? [...chain[i].references, ...chain[i].subsets].find(ref => ref.id && shown.has(ref.id))?.id : undefined;
        if (performed) return performed;
    }
    return undefined;
}

