/**
 * Interconnection View (8.2.3.11–8.2.3.13, Table 9 "Part with Graphical
 * Compartment", Table 11). Each exposed part or definition is drawn with its
 * graphical compartment: the parts it owns or inherits, nested to a depth,
 * with ports on the boundaries and connections, interfaces, flows and
 * bindings between them.
 *
 * Node and port ids are feature paths (`Pkg::part1.part2.p3`), so two parts
 * typed by one definition get distinct nodes and ports.
 *
 * - Ports straddle their node's boundary. `in` ports sit on the left and
 *   `out` ports on the right; other ports on the side their connections leave
 *   or arrive from (a boundary port connected inwards on the side the flow
 *   enters).
 * - Port labels are inside the node when it has a graphical compartment or is
 *   itself nested (Table 9 figure), outside otherwise ("Part with Ports").
 * - A connection end below the shown depth ends at a proxy dot on the
 *   innermost shown part, labelled with the rest of the path (`.part4`,
 *   Table 11 "Proxy Connection").
 */

import type { FeatureEntry, ModelConnection, ModelElement, ModelIndex } from '../model/modelIndex';
import type { Production } from '../notation/catalogue';
import { connectionLabel, featureRow, type LabelContext } from '../notation/labels';
import { line, type TextLine } from '../notation/text';
import { connectionLabels, connectionProduction, elementNode, exposedElements, semanticClasses, viewFrame, type NodeOptions } from './common';
import type { DiagramGraph, GraphEdge, GraphNode, GraphPort, PortSide } from '../core/graph';
import { passesFilters, type ViewSpec } from './viewSpec';

export interface InterconnectionOptions extends NodeOptions {
    /** Levels of nested parts drawn inside an exposed element (Table 11 "Nested" vs "Proxy Connection"). */
    readonly interconnectionDepth?: number;
}

const DEFAULT_DEPTH = 6;

/** Feature kinds drawn as nodes in a graphical compartment. */
const NESTED_KINDS = new Set(['part', 'item']);


interface PortDraft {
    id: string;
    nodeId: string;
    element?: ModelElement;
    proxy: boolean;
    label: TextLine[];
    direction?: 'in' | 'out' | 'inout';
    dashed: boolean;
    labelInside: boolean;
    ports: PortDraft[];
    votes: { left: number; right: number };
}

interface NodeDraft {
    node: GraphNode;
    element: ModelElement;
    ports: PortDraft[];
    children: NodeDraft[];
}

export function buildInterconnectionView(index: ModelIndex, view: ViewSpec, options: InterconnectionOptions): DiagramGraph {
    const depth = options.interconnectionDepth ?? DEFAULT_DEPTH;
    const exposed = exposedElements(index, view).filter(element => element.kind !== 'port');
    const exposedIds = new Set(exposed.map(element => element.id));
    // An element exposed inside another exposed element is drawn within it.
    const roots = exposed.filter(element => {
        for (let owner = index.owner(element); owner; owner = index.owner(owner)) if (exposedIds.has(owner.id)) return false;
        return true;
    });
    const exposedNamespaces = new Set(view.exposes.filter(e => e.mode !== 'element' && e.targetId).map(e => e.targetId as string));
    const context: LabelContext = { index, viewNamespaceId: view.namespaceId, shown: exposedIds, exposedNamespaces };

    const nodes = new Map<string, NodeDraft>();
    const ports = new Map<string, PortDraft>();

    const portDraft = (entry: FeatureEntry, id: string, nodeId: string, labelInside: boolean): PortDraft => {
        const element = entry.element;
        const draft: PortDraft = {
            id, nodeId, element, proxy: false,
            label: [portLabel(element)],
            direction: portDirection(index, element),
            dashed: element.isReference,
            labelInside,
            ports: [],
            votes: { left: 0, right: 0 },
        };
        draft.ports = index.features(element.id)
            .filter(nested => nested.element.kind === 'port' && nested.element.name && passesFilters(nested.element, view.filters))
            .map(nested => portDraft(nested, `${id}.${nested.element.name}`, nodeId, false));
        ports.set(id, draft);
        draft.ports.forEach(nested => ports.set(nested.id, nested));
        return draft;
    };

    const nodeDraft = (element: ModelElement, id: string, level: number, nested: boolean): NodeDraft => {
        const features = index.features(element.id).filter(entry => entry.element.name && passesFilters(entry.element, view.filters));
        const childEntries = level < depth ? features.filter(entry => NESTED_KINDS.has(entry.element.kind)) : [];
        const children = childEntries.map(entry => nodeDraft(entry.element, `${id}.${entry.element.name}`, level + 1, true));
        // A nested node is named within the node around it, never qualified.
        const nodeContext: LabelContext = nested && element.ownerId
            ? { ...context, shown: new Set([...exposedIds, element.ownerId]) }
            : context;
        const base = elementNode(index, element, nodeContext, options, new Set(), id);
        const labelInside = nested || children.length > 0;
        const draft: NodeDraft = {
            element,
            // Name compartment and graphical compartment only, as in the figures of
            // Table 9 and 11: ports and parts are drawn, not listed.
            node: { ...base, compartments: [] },
            ports: features.filter(entry => entry.element.kind === 'port')
                .map(entry => portDraft(entry, `${id}.${entry.element.name}`, id, labelInside)),
            children,
        };
        nodes.set(id, draft);
        return draft;
    };
    const drafts = roots.map(root => nodeDraft(root, root.id, 0, false));

    // Connections, from every shown node whose element (or one of its generals) declares them.
    const edges: GraphEdge[] = [];
    const drawn = new Set<string>();
    /**
     * Where a connection end is drawn: the shown node or port its feature chain reaches, else a proxy on the
     * innermost shown node, the connection's own context included (an attribute of the part itself, as in
     * `bind payload.mass = massBudget;`). The proxy is only added once the edge is drawn (`placeEnd`), so a
     * connection with an end that cannot be shown leaves no dot behind.
     */
    interface End { readonly id: string; readonly proxyOf?: string; readonly label?: string }
    const endOf = (nodeId: string, element: ModelElement, path: string): End | undefined => {
        // Feature chains are written `a.b`, sometimes `a::b`: both step into a's features.
        const chain = index.resolvePath(path.replace(/::/g, '.'), element.id) ?? index.resolvePath(path, element.id);
        if (!chain?.length) return undefined;
        let shown = nodeId;
        let shownAt = -1;
        let current = nodeId;
        chain.forEach((member, i) => {
            current = `${current}.${member.name}`;
            if (shownAt === i - 1 && (nodes.has(current) || ports.has(current))) {
                shown = current;
                shownAt = i;
            }
        });
        if (shownAt === chain.length - 1 || ports.has(shown)) return { id: shown };
        // A part of the context that is not drawn lies below the shown depth: none of its connections are drawn.
        if (!nodes.has(shown) || (shownAt === -1 && NESTED_KINDS.has(chain[0].kind))) return undefined;
        // The end lies below the shown depth: a proxy on the innermost shown part.
        const rest = chain.slice(shownAt + 1).map(member => member.name).join('.');
        return { id: `${shown}.${rest}`, proxyOf: shown, label: `.${rest}` };
    };
    const placeEnd = (end: End): string => {
        if (end.proxyOf && !ports.has(end.id)) {
            const owner = nodes.get(end.proxyOf);
            const proxy: PortDraft = {
                id: end.id, nodeId: end.proxyOf, proxy: true, label: [line('port-label', end.label ?? '')],
                dashed: false, labelInside: true, ports: [], votes: { left: 0, right: 0 },
            };
            owner?.ports.push(proxy);
            ports.set(end.id, proxy);
        }
        return end.id;
    };
    const contextsOf = (element: ModelElement): Set<string> => {
        const result = new Set<string>();
        const visit = (current: ModelElement): void => {
            if (result.has(current.id)) return;
            result.add(current.id);
            for (const ref of [...current.types, ...current.specializes, ...current.subsets, ...current.redefines]) {
                const general = index.get(ref.id);
                if (general) visit(general);
            }
        };
        visit(element);
        return result;
    };
    const byContext = new Map<string, ModelConnection[]>();
    for (const connection of index.connections) {
        const list = byContext.get(connection.contextId) ?? [];
        list.push(connection);
        byContext.set(connection.contextId, list);
    }
    const connect = (nodeId: string, element: ModelElement, connection: ModelConnection): void => {
        const production = connectionProduction(index, connection);
        if (!production) return;
        const connectionElement = index.get(connection.elementId);
        if (connectionElement && !passesFilters(connectionElement, view.filters)) return;
        if (connection.ends) {
            const found = connection.ends.map(end => endOf(nodeId, element, end.path));
            const ends = found.filter(Boolean).length >= 2 ? found.map(end => end && placeEnd(end)) : [];
            naryConnection(nodes.get(nodeId)?.children, nodeId, connection, connectionElement, ends);
            return;
        }
        const sourceEnd = endOf(nodeId, element, connection.source);
        const targetEnd = endOf(nodeId, element, connection.target);
        if (!sourceEnd || !targetEnd || sourceEnd.id === targetEnd.id) return;
        const source = placeEnd(sourceEnd);
        const target = placeEnd(targetEnd);
        const id = `${production}:${source}->${target}`;
        if (drawn.has(id)) return;
        drawn.add(id);
        edges.push({
            id, production, elementId: connection.elementId, source, target,
            labels: connectionLabels(connectionElement, connection, production),
            layoutReversed: false,
            classes: connectionElement ? semanticClasses(connectionElement).filter(c => c.startsWith('sysml-meta-')) : [],
        });
        vote(source, target, 'source');
        vote(target, source, 'target');
    };
    /**
     * An n-ary connection (8.2.3.13 `n-ary-connection`): a dot named with the
     * connection's declaration, inside the node that declares it, and a segment
     * from the dot to each end shown, labelled with the end's role name and
     * multiplicity at the end. Drawn when at least two ends are shown.
     */
    const naryConnection = (
        siblings: NodeDraft[] | undefined, scope: string, connection: ModelConnection,
        connectionElement: ModelElement | undefined, ends: readonly (string | undefined)[],
    ): void => {
        if (!siblings || !connection.ends || !connectionElement || ends.filter(Boolean).length < 2) return;
        const dotId = `${scope}.#nary:${connection.elementId ?? connection.name}`;
        if (drawn.has(dotId)) return;
        drawn.add(dotId);
        const label = connectionLabel(connectionElement);
        const dot: GraphNode = {
            id: dotId, production: 'n-ary-connection-dot', elementId: connection.elementId,
            header: label ? [label] : [], compartments: [], children: [], ports: [],
            classes: semanticClasses(connectionElement).filter(c => c.startsWith('sysml-meta-')),
        };
        siblings.push({ element: connectionElement, node: dot, ports: [], children: [] });
        connection.ends.forEach((end, i) => {
            const target = ends[i];
            if (!target) return;
            const lines = [
                ...(end.name ? [line('edge-label', end.name)] : []),
                ...(end.multiplicity ? [line('edge-label', end.multiplicity)] : []),
            ];
            edges.push({
                id: `n-ary-segment:${dotId}->${target}#${i}`, production: 'n-ary-segment', elementId: connection.elementId,
                source: dotId, target, labels: lines.length ? [{ placement: 'target', lines }] : [],
                // Every other end before the dot, so the dot sits among its ends as in Table 11.
                layoutReversed: i % 2 === 1, classes: [],
            });
            vote(target, dotId, 'target');
        });
    };
    const ownerNode = (endId: string): string => ports.get(endId)?.nodeId ?? endId;
    const vote = (end: string, other: string, role: 'source' | 'target'): void => {
        const port = ports.get(end);
        if (!port) return;
        const otherNode = ownerNode(other);
        // A boundary port connected inwards faces the other way round.
        const inward = otherNode.startsWith(`${port.nodeId}.`);
        const right = (role === 'source') !== inward;
        if (right) port.votes.right++;
        else port.votes.left++;
    };
    for (const [nodeId, draft] of nodes) {
        for (const contextId of contextsOf(draft.element)) {
            for (const connection of byContext.get(contextId) ?? []) connect(nodeId, draft.element, connection);
        }
    }
    // Connections declared where the exposed elements are members (`expose context::*`).
    for (const namespaceId of exposedNamespaces) {
        for (const connection of byContext.get(namespaceId) ?? []) {
            const element = index.get(namespaceId);
            if (!element) continue;
            const rootOf = (path: string): string | undefined => {
                const first = index.resolvePath(path.replace(/::/g, '.'), namespaceId)?.[0];
                return first && nodes.has(first.id) ? first.id : undefined;
            };
            if (connection.ends) {
                const found = connection.ends.map((end): End | undefined => {
                    const root = rootOf(end.path);
                    const rest = end.path.replace(/::/g, '.').split('.').slice(1).join('.');
                    const rootDraft = root ? nodes.get(root) : undefined;
                    return !root ? undefined : !rest ? { id: root } : rootDraft ? endOf(root, rootDraft.element, rest) : undefined;
                });
                const ends = found.filter(Boolean).length >= 2 ? found.map(end => end && placeEnd(end)) : [];
                naryConnection(drafts, namespaceId, connection, index.get(connection.elementId), ends);
                continue;
            }
            const source = rootOf(connection.source);
            const target = rootOf(connection.target);
            if (!source || !target) continue;
            const strip = (path: string): string => path.replace(/::/g, '.').split('.').slice(1).join('.');
            const end = (rootId: string, path: string): End | undefined => {
                const rest = strip(path);
                if (!rest) return { id: rootId };
                const root = nodes.get(rootId);
                return root ? endOf(rootId, root.element, rest) : undefined;
            };
            const sourceEnd = end(source, connection.source);
            const targetEnd = end(target, connection.target);
            if (!sourceEnd || !targetEnd || sourceEnd.id === targetEnd.id) continue;
            const production = connectionProduction(index, connection);
            if (!production) continue;
            const s = placeEnd(sourceEnd);
            const t = placeEnd(targetEnd);
            const id = `${production}:${s}->${t}`;
            if (drawn.has(id)) continue;
            drawn.add(id);
            const connectionElement = index.get(connection.elementId);
            edges.push({
                id, production, elementId: connection.elementId, source: s, target: t,
                labels: connectionLabels(connectionElement, connection, production), layoutReversed: false,
                classes: [],
            });
            vote(s, t, 'source');
            vote(t, s, 'target');
        }
    }

    const finishNode = (draft: NodeDraft): GraphNode => {
        const sides = assignSides(draft.ports);
        return {
            ...draft.node,
            ports: draft.ports.map(port => finishPort(port, sides.get(port.id) ?? 'left')),
            children: draft.children.map(finishNode),
        };
    };
    return { frame: viewFrame(index, view), layout: 'interconnection', nodes: drafts.map(finishNode), edges: flowsOnConnections(edges) };
}

/**
 * Sides of a node's ports: `in` left, `out` right; otherwise the side most of
 * its connections face; unconnected ports on the side with fewer ports
 * (left first).
 */
function assignSides(ports: readonly PortDraft[]): Map<string, PortSide> {
    const sides = new Map<string, PortSide>();
    const count = { left: 0, right: 0 };
    // A port with nested ports takes the room of all of them.
    const set = (port: PortDraft, side: 'left' | 'right'): void => {
        sides.set(port.id, side);
        count[side] += Math.max(1, port.ports.length);
    };
    const votes = (port: PortDraft): { left: number; right: number } => port.ports.reduce(
        (sum, nested) => ({ left: sum.left + votes(nested).left, right: sum.right + votes(nested).right }), port.votes);
    const undecided: PortDraft[] = [];
    for (const port of ports) {
        const v = votes(port);
        if (v.left !== v.right) set(port, v.left > v.right ? 'left' : 'right');
        else if (port.direction === 'in') set(port, 'left');
        else if (port.direction === 'out') set(port, 'right');
        else undecided.push(port);
    }
    for (const port of undecided) set(port, count.left <= count.right ? 'left' : 'right');
    return sides;
}

function finishPort(port: PortDraft, side: PortSide): GraphPort {
    const vertical = side === 'left' || side === 'right';
    return {
        id: port.id,
        production: port.proxy ? (vertical ? 'proxy-v' : 'proxy-h') : (`port-${side[0]}` as Production),
        elementId: port.element?.id,
        label: port.label,
        direction: port.direction,
        side,
        dashed: port.dashed,
        labelInside: port.labelInside,
        ports: port.ports.map(nested => finishPort(nested, side)),
        classes: port.element ? semanticClasses(port.element) : ['sysml-proxy-end'],
    };
}

/** `p1 : PortDef1`: the port's row without the direction keyword, which its glyph shows. */
function portLabel(element: ModelElement): TextLine {
    const row = featureRow({ element, inherited: false });
    const segments = [...row.segments];
    const first = segments.findIndex(segment => segment.kind === 'kw' && /^(in|out|inout)$/.test(segment.text.trim()));
    if (first >= 0) segments.splice(first, segments[first + 1]?.text === ' ' ? 2 : 1);
    return { role: 'port-label', segments };
}

/**
 * Direction shown in a port (Table 9 "Part with Ports"): the port's own
 * direction, else that of its directed features (all `in`, all `out`, or
 * both: `inout`), reversed for a conjugated port.
 */
export function portDirection(index: ModelIndex, port: ModelElement): 'in' | 'out' | 'inout' | undefined {
    if (port.direction) return port.direction;
    const directions = new Set(index.features(port.id)
        .filter(entry => entry.element.kind !== 'port' && entry.element.direction)
        .map(entry => entry.element.direction));
    if (!directions.size) return undefined;
    const direction = directions.size > 1 || directions.has('inout') ? 'inout' : directions.has('in') ? 'in' : 'out';
    if (!port.conjugated || direction === 'inout') return direction;
    return direction === 'in' ? 'out' : 'in';
}

/**
 * A flow between the same two ports as a connection is drawn on that
 * connection (8.2.3.16 flow-on-connection, Table 14): a flow node glyph on
 * the line in the flow's direction, and its payload in the line's label,
 * instead of a second line beside it.
 */
function flowsOnConnections(edges: GraphEdge[]): GraphEdge[] {
    const carriers = new Map<string, number>();
    edges.forEach((edge, i) => {
        if (edge.production !== 'connection-graphical' && edge.production !== 'interface-connection') return;
        carriers.set(`${edge.source}|${edge.target}`, i);
        if (!carriers.has(`${edge.target}|${edge.source}`)) carriers.set(`${edge.target}|${edge.source}`, i);
    });
    const result = [...edges];
    const carried = new Set<GraphEdge>();
    for (const edge of edges) {
        if (edge.production !== 'flow') continue;
        const i = carriers.get(`${edge.source}|${edge.target}`);
        if (i === undefined) continue;
        const carrier = result[i];
        const forward = carrier.source === edge.source;
        const flowLines = edge.labels.flatMap(label => label.lines);
        const center = carrier.labels.find(label => label.placement === 'center');
        const labels = flowLines.length
            ? center
                ? carrier.labels.map(label => label === center ? { ...label, lines: [...label.lines, ...flowLines] } : label)
                : [...carrier.labels, { placement: 'center' as const, lines: flowLines }]
            : carrier.labels;
        result[i] = { ...carrier, labels, flows: [...carrier.flows ?? [], { forward, ...(edge.elementId ? { elementId: edge.elementId } : {}) }] };
        carried.add(edge);
    }
    return result.filter(edge => !carried.has(edge));
}
