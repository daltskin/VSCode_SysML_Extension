/**
 * Places nodes, ports and edges with ELK's layered algorithm: ports on fixed
 * sides straddling the node boundary, nested nodes laid out together with
 * their parents, orthogonal edge routing, and labels as layout objects so
 * they never overlap nodes. The view frame is added around the result.
 *
 * The ELK instance is passed in: the webview uses the vendored bundle, tests
 * use elkjs from node_modules.
 */

import type { ElkExtendedEdge, ElkLabel, ElkNode, ElkPort } from 'elkjs/lib/elk-api';
import { type TextLine, type TextMeasurer } from '../notation/text';
import type { DiagramGraph, EdgeLabel, GraphEdge, GraphNode, GraphPort, LayoutDirection, PortSide } from '../views/graph';
import { layoutLanes, type LaneLayout } from './laneLayout';
import { findLineJumps, type LineJump } from './lineJumps';
import { endLabel, routeOverlayEdge } from './overlayRouter';

/** Room an end marker takes on an edge before its first bend. */
const MARKER_CLEARANCE = 16;
import { blockHeight, blockWidth, measureLines, measureNode, symbolSize, type MeasuredLine, type NodeMeasure } from './measure';
import type { LayoutMetrics } from './metrics';

export interface ElkLike {
    layout(graph: ElkNode): Promise<ElkNode>;
}

export interface Point { readonly x: number; readonly y: number }
export interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

export interface LaidOutPort {
    readonly port: GraphPort;
    readonly box: Box;
    readonly side: PortSide;
    readonly label?: { readonly box: Box; readonly lines: readonly MeasuredLine[] };
    readonly ports: readonly LaidOutPort[];
}

export interface LaidOutNode {
    readonly node: GraphNode;
    readonly box: Box;
    readonly measure: NodeMeasure;
    readonly children: readonly LaidOutNode[];
    readonly ports: readonly LaidOutPort[];
    /** Name of a symbol (fork1, decision1), outside it (Table 15). */
    readonly label?: { readonly box: Box; readonly lines: readonly MeasuredLine[] };
}

export interface LaidOutLabel {
    readonly label: EdgeLabel;
    readonly box: Box;
    readonly lines: readonly MeasuredLine[];
}

export interface LaidOutEdge {
    readonly edge: GraphEdge;
    /** Route from the edge's source to its target. */
    readonly points: readonly Point[];
    readonly labels: readonly LaidOutLabel[];
    readonly jumps: readonly LineJump[];
    /** The route was placed by hand (positions.ts `edges`). */
    readonly pinned?: boolean;
}

export interface LaidOutFrame {
    readonly box: Box;
    readonly tab: { readonly box: Box; readonly lines: readonly MeasuredLine[] };
    readonly infoTopRight?: { readonly box: Box; readonly lines: readonly MeasuredLine[] };
    readonly infoBottomRight?: { readonly box: Box; readonly lines: readonly MeasuredLine[] };
}

export interface LaidOutDiagram {
    readonly graph: DiagramGraph;
    readonly frame: LaidOutFrame;
    readonly nodes: readonly LaidOutNode[];
    readonly edges: readonly LaidOutEdge[];
    readonly width: number;
    readonly height: number;
}

export interface LayoutOptions {
    readonly elk: ElkLike;
    readonly measurer: TextMeasurer;
    readonly metrics: LayoutMetrics;
    readonly lineJumps?: boolean;
    /** `auto` (the default): trees and nesting downwards, flows and interconnections to the right. */
    readonly direction?: LayoutDirection;
    /** Long chains broken into rows (or columns) to fit `aspectRatio`. */
    readonly wrap?: boolean;
    /** Boxes not connected to each other packed in rows, not lined up in one long row. */
    readonly pack?: boolean;
    /** Width over height the diagram should come close to; A4 portrait is about 0.7. */
    readonly aspectRatio?: number;
}

/** Width over height of an A4 page, portrait. */
export const PAGE_ASPECT_RATIO = 0.7;

/** The direction ELK lays the graph out in. */
export function elkDirection(graph: DiagramGraph, direction: LayoutDirection = 'auto'): 'DOWN' | 'RIGHT' {
    if (direction === 'down') return 'DOWN';
    if (direction === 'right') return 'RIGHT';
    return graph.layout === 'tree' || graph.layout === 'nested' ? 'DOWN' : 'RIGHT';
}

const SIDES: Readonly<Record<PortSide, string>> = { left: 'WEST', right: 'EAST', top: 'NORTH', bottom: 'SOUTH' };

/**
 * Lays the graph out in the direction asked for. Ports stay on the left and
 * right of their nodes in every direction: top to bottom, edges between ports
 * leave and arrive sideways. ELK rejects a few nested port configurations in
 * a direction it was not built for; those are laid out in the automatic direction.
 */
export async function layoutDiagram(graph: DiagramGraph, options: LayoutOptions): Promise<LaidOutDiagram> {
    const direction = elkDirection(graph, options.direction);
    const automatic = elkDirection(graph, 'auto');
    const arranged = !!(options.wrap || options.pack);
    const attempts: (() => Promise<LaidOutDiagram>)[] = [
        () => options.wrap ? betterWrapped(graph, options, direction) : layoutWith(graph, options, direction),
        // Wrapping and packing are ELK features it does not support in every graph: without them.
        ...(arranged ? [() => layoutWith(graph, { ...options, wrap: false, pack: false }, direction)] : []),
        ...(direction !== automatic ? [() => layoutWith(graph, { ...options, wrap: false, pack: false }, automatic)] : []),
    ];
    for (let i = 0; ; i++) {
        try {
            return await attempts[i]();
        } catch (error) {
            if (i === attempts.length - 1) throw error;
        }
    }
}

/**
 * ELK wraps by its own estimate of the result, which can come out further from
 * the ratio asked for than not wrapping at all (a flow running down, wrapped
 * into columns side by side): the layout closer to the ratio is kept.
 */
/** Root options a graph laid out on its own does not take: it has its own padding and place. */
const SEPARATE_IGNORES = new Set(['elk.padding', 'elk.hierarchyHandling', 'elk.json.shapeCoords', 'elk.json.edgeCoords']);

async function betterWrapped(graph: DiagramGraph, options: LayoutOptions, direction: 'DOWN' | 'RIGHT'): Promise<LaidOutDiagram> {
    const ratio = options.aspectRatio ?? PAGE_ASPECT_RATIO;
    const distance = (layout: LaidOutDiagram): number => Math.abs(Math.log(layout.width / Math.max(1, layout.height) / ratio));
    const wrapped = await layoutWith(graph, options, direction);
    const unwrapped = await layoutWith(graph, { ...options, wrap: false }, direction);
    return distance(wrapped) < distance(unwrapped) ? wrapped : unwrapped;
}

/**
 * Wrapping and packing, as ELK options on the graph built for it.
 *
 * Wrapping (`elk.layered.wrapping`) breaks the layers of each graph into
 * chunks laid side by side, so a long chain turns like text on a page.
 *
 * Packing lays each graph whose edges stay inside it (between its own children,
 * or between its ports and its children) out on its own, its connected
 * components placed in rows (`elk.separateConnectedComponents`). ELK can only
 * do that for a graph no edge enters from outside or crosses levels within, so
 * graphs with such edges keep one row.
 */
function arrange(root: ElkNode, options: LayoutOptions): void {
    const ratio = options.aspectRatio ?? PAGE_ASPECT_RATIO;
    const parentOf = new Map<string, string>();
    const ownerOfPort = new Map<string, string>();
    const containers: ElkNode[] = [];
    const visit = (node: ElkNode): void => {
        for (const port of node.ports ?? []) ownerOfPort.set(port.id, node.id);
        if (!node.children?.length) return;
        containers.push(node);
        for (const child of node.children) {
            parentOf.set(child.id, node.id);
            visit(child);
        }
    };
    visit(root);
    const ancestors = (id: string): string[] => {
        const chain: string[] = [];
        for (let at = parentOf.get(id); at !== undefined; at = parentOf.get(at)) chain.push(at);
        return chain;
    };
    /** The graph an edge lies in, or undefined for an edge between levels. */
    const graphOf = (edge: ElkExtendedEdge): string | undefined => {
        const [a, b] = [edge.sources[0], edge.targets[0]];
        const nodeA = ownerOfPort.get(a) ?? a;
        const nodeB = ownerOfPort.get(b) ?? b;
        const parentA = parentOf.get(nodeA);
        const parentB = parentOf.get(nodeB);
        if (parentA === parentB) return parentA;
        // A container's port to one of its children.
        if (ownerOfPort.has(a) && parentB === nodeA) return nodeA;
        if (ownerOfPort.has(b) && parentA === nodeB) return nodeB;
        return undefined;
    };
    // Graphs an edge between levels runs through cannot be laid out on their own.
    const tangled = new Set<string>();
    for (const edge of root.edges ?? []) {
        if (graphOf(edge) !== undefined) continue;
        for (const end of [...edge.sources, ...edge.targets]) {
            const node = ownerOfPort.get(end) ?? end;
            for (const id of ancestors(node)) tangled.add(id);
            if (ownerOfPort.has(end)) tangled.add(node);
        }
    }
    for (const container of containers) {
        const layoutOptions = { ...container.layoutOptions };
        if (options.wrap) {
            layoutOptions['elk.layered.wrapping.strategy'] = 'MULTI_EDGE';
            layoutOptions['elk.aspectRatio'] = String(ratio);
        }
        if (options.pack && !tangled.has(container.id) && (container.children?.length ?? 0) > 2) {
            // Laid out on its own, the graph takes none of the root's options: give them to it.
            if (container !== root) {
                for (const [key, value] of Object.entries(root.layoutOptions ?? {})) {
                    if (!(key in layoutOptions) && !SEPARATE_IGNORES.has(key)) layoutOptions[key] = value;
                }
            }
            // ELK's rows of components come out much narrower than the ratio asked for.
            layoutOptions['elk.hierarchyHandling'] = 'SEPARATE_CHILDREN';
            layoutOptions['elk.separateConnectedComponents'] = 'true';
            layoutOptions['elk.aspectRatio'] = String(Math.max(1, ratio * 1.5));
        }
        container.layoutOptions = layoutOptions;
    }
}

async function layoutWith(graph: DiagramGraph, options: LayoutOptions, direction: 'DOWN' | 'RIGHT'): Promise<LaidOutDiagram> {
    const { measurer, metrics } = options;
    const measures = new Map<string, NodeMeasure>();
    const portLabels = new Map<string, MeasuredLine[]>();
    const edgeLabels = new Map<string, MeasuredLine[][]>();

    // Edges that share a target group meet at one hidden port on the target node.
    const groupPorts = new Map<string, { nodeId: string; side: string }>();
    const groupCounts = new Map<string, number>();
    for (const edge of graph.edges) if (edge.targetGroup) groupCounts.set(edge.targetGroup, (groupCounts.get(edge.targetGroup) ?? 0) + 1);
    for (const edge of graph.edges) {
        if (!edge.targetGroup || (groupCounts.get(edge.targetGroup) ?? 0) < 2 || groupPorts.has(edge.targetGroup)) continue;
        // The port faces the edges: the side they leave from (reversed) or arrive at.
        const side = edge.layoutReversed ? (direction === 'DOWN' ? 'SOUTH' : 'EAST') : (direction === 'DOWN' ? 'NORTH' : 'WEST');
        groupPorts.set(edge.targetGroup, { nodeId: edge.target, side });
    }
    const groupPortId = (group: string): string => `${group}#anchor`;
    const endpoints = new Set(graph.edges.flatMap(edge => [edge.source, edge.target]));
    const portLabelHeight = Math.ceil(measurer.lineHeight('port-label'));
    /** Hidden edges that order the regions of a parallel state; never drawn. */
    const regionEdges: ElkExtendedEdge[] = [];

    // Swimlanes (laneLayout.ts): a lane container is a fixed box for ELK; its
    // lanes, their nodes and the edges among them are placed by layoutLanes.
    const laneContainerOf = new Map<string, string>();
    const collectLanes = (node: GraphNode, container?: string): void => {
        const inside = node.lanes ? node.id : container;
        if (container) laneContainerOf.set(node.id, container);
        for (const port of node.ports) if (container) laneContainerOf.set(port.id, container);
        node.children.forEach(child => collectLanes(child, inside));
    };
    graph.nodes.forEach(node => collectLanes(node));
    const laneEdge = (edge: GraphEdge): string | undefined => laneContainerOf.get(edge.source) ?? laneContainerOf.get(edge.target);
    const laneLayouts = new Map<string, LaneLayout>();
    const ownerOfPort = new Map<string, string>();
    const collectPortOwners = (node: GraphNode): void => {
        for (const port of node.ports) ownerOfPort.set(port.id, node.id);
        node.children.forEach(collectPortOwners);
    };
    graph.nodes.forEach(collectPortOwners);
    /** Width of the bar of a port with nested ports (Table 9 "Part with Ports"): room for its vertical label. */
    const barWidth = Math.max(metrics.portSize, portLabelHeight + 6);
    /**
     * Spacing of a graph's nodes and edges. ELK reads it from the node that
     * owns the graph, so each compound node carries it too, not only the root.
     */
    const spacing: Record<string, string> = {
        'elk.spacing.nodeNode': String(metrics.nodeSpacing),
        'elk.layered.spacing.nodeNodeBetweenLayers': String(metrics.layerSpacing),
        'elk.spacing.edgeEdge': String(metrics.edgeSpacing),
        'elk.layered.spacing.edgeEdgeBetweenLayers': String(metrics.edgeSpacing),
        'elk.spacing.edgeNode': String(metrics.edgeNodeSpacing),
        // Bends keep clear of end markers too (diamond 16, triangle with dots up to 22).
        'elk.layered.spacing.edgeNodeBetweenLayers': String(metrics.edgeNodeSpacing + MARKER_CLEARANCE),
        'elk.spacing.edgeLabel': '4',
        'elk.spacing.labelNode': '6',
    };
    // Decision and merge diamonds: their edges leave (or arrive) from separate vertices.
    const diamondEnds = diamondPorts(graph, direction);
    const root: ElkNode = {
        id: '__root__',
        layoutOptions: {
            'elk.algorithm': 'layered',
            'elk.direction': direction,
            'elk.edgeRouting': 'ORTHOGONAL',
            'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
            'elk.json.shapeCoords': 'ROOT',
            'elk.json.edgeCoords': 'ROOT',
            'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
            'elk.layered.crossingMinimization.forceNodeModelOrder': 'false',
            'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
            'elk.layered.mergeEdges': 'false',
            ...spacing,
            'elk.spacing.portPort': String(metrics.portSize),
            'elk.padding': '[top=0,left=0,bottom=0,right=0]',
        },
        children: graph.nodes.map(toElkNode),
        edges: graph.edges.filter(edge => !edge.overlay && !laneEdge(edge)).map(toElkEdge),
    };
    root.edges = [...root.edges ?? [], ...regionEdges];

    function toElkNode(node: GraphNode): ElkNode {
        const measure = measureNode(node, measurer, metrics);
        measures.set(node.id, measure);
        if (node.lanes) return laneContainer(node, measure);
        if (symbolSize(node)) {
            // A symbol keeps its size; its name is a label above it, which ELK keeps clear of edges.
            const dot = node.production === 'n-ary-connection-dot';
            return {
                id: node.id,
                width: measure.width,
                height: measure.height,
                layoutOptions: {
                    // An actor's name is below the figure (8.2.3.21 actor).
                    'elk.nodeSize.constraints': '',
                    'elk.nodeLabels.placement': node.production === 'actor' ? 'OUTSIDE V_BOTTOM H_CENTER' : symbolLabelPlacement(diamondEnds.nodes.get(node.id)),
                    ...(dot ? { 'elk.portConstraints': 'FIXED_SIDE', 'elk.portAlignment.default': 'CENTER' } : {}),
                    ...(diamondEnds.nodes.has(node.id) ? { 'elk.portConstraints': 'FIXED_POS' } : {}),
                },
                // An n-ary connection's segments branch from one point on each side of its dot.
                ports: dot ? (['in', 'out'] as const).map((end): ElkPort => ({
                    id: `${node.id}#${end}`, width: 0, height: 0,
                    layoutOptions: {
                        'elk.port.side': end === 'in' ? (direction === 'DOWN' ? 'NORTH' : 'WEST') : (direction === 'DOWN' ? 'SOUTH' : 'EAST'),
                        'elk.port.borderOffset': '0',
                    },
                })) : (diamondEnds.nodes.get(node.id) ?? []).map((side): ElkPort => {
                    // A port on a vertex of the diamond: the middle of a side of its box.
                    const at = { NORTH: [measure.width / 2, 0], SOUTH: [measure.width / 2, measure.height], WEST: [0, measure.height / 2], EAST: [measure.width, measure.height / 2] }[side];
                    return {
                        id: `${node.id}#${side}`, x: at[0], y: at[1], width: 0, height: 0,
                        layoutOptions: { 'elk.port.side': side, 'elk.port.borderOffset': '0' },
                    };
                }),
                labels: measure.header.length ? [{
                    id: `${node.id}#label`,
                    text: node.header.map(lineText).join('\n'),
                    width: Math.ceil(blockWidth(measure.header)),
                    height: blockHeight(measure.header),
                }] : [],
            };
        }
        const compound = node.children.length > 0;
        // Labels inside the node sit below their port (Table 9): room beside and below the ports.
        const inside = node.ports.filter(port => port.labelInside && !port.ports.length);
        const insideWidth = (side: PortSide): number => Math.max(0, ...inside.filter(port => port.side === side)
            .map(port => Math.ceil(blockWidth(measureLines(measurer, port.label)))));
        const left = insideWidth('left');
        const right = insideWidth('right');
        const minWidth = Math.max(measure.width, compound ? 0 : left + right + 3 * metrics.portSize);
        const fixedOrder = node.ports.some(port => port.ports.length > 0);
        // A bar is as long as its name written along it.
        const barLength = Math.max(0, ...node.ports.filter(port => port.ports.length && (port.side === 'left' || port.side === 'right'))
            .map(port => Math.ceil(blockWidth(measureLines(measurer, port.label))) + 2 * metrics.portSize));
        // Ports with their labels below them fit under the name compartment.
        const perSide = Math.max(0, ...(['left', 'right'] as const).map(side => inside.filter(port => port.side === side).length));
        const insideHeight = perSide ? measure.headerHeight + perSide * (metrics.portSize + portLabelHeight + 4) + 4 : 0;
        const footerHeight = measure.footerHeight ?? 0;
        const minHeight = Math.max(measure.height + footerHeight, insideHeight, barLength ? measure.headerHeight / 2 + barLength + metrics.portSize : 0);
        const elk: ElkNode = {
            id: node.id,
            layoutOptions: {
                'elk.portConstraints': fixedOrder ? 'FIXED_ORDER' : 'FIXED_SIDE',
                'elk.portLabels.placement': 'OUTSIDE',
                // Only declared ports size a node: ELK would grow it for the implicit
                // ports of edges drawn to the node itself.
                'elk.nodeSize.constraints': node.ports.length ? 'MINIMUM_SIZE PORTS' : 'MINIMUM_SIZE',
                'elk.nodeSize.minimum': `(${minWidth},${minHeight})`,
                // Nodes of one layer line up at the side facing the previous layer.
                'elk.alignment': direction === 'DOWN' ? 'TOP' : 'LEFT',
                ...(node.ports.length ? {
                    // Ports stay clear of the name compartment, and of each other's labels. Not on a
                    // node with children: there ELK places the ports from the padding, and this spacing
                    // would shift its edges (not its nodes) down by the top spacing.
                    ...(compound ? {} : { 'elk.spacing.portsSurrounding': `[top=${measure.headerHeight},left=${metrics.portSize},bottom=${inside.length ? portLabelHeight + 4 : 4},right=${metrics.portSize}]` }),
                    'elk.spacing.portPort': String(portSpacing(node, inside.length > 0)),
                } : {}),
                ...(compound ? {
                    ...spacing,
                    'elk.padding': `[top=${measure.height + metrics.nestedPadding / 2},left=${Math.max(metrics.nestedPadding, left + metrics.portSize)},bottom=${metrics.nestedPadding + footerHeight},right=${Math.max(metrics.nestedPadding, right + metrics.portSize)}]`,
                } : {}),
            },
            width: minWidth,
            height: minHeight,
            ports: [
                ...elkPortsOf(node, fixedOrder),
                ...[...groupPorts].filter(([, port]) => port.nodeId === node.id).map(([group, port]): ElkPort => ({
                    id: groupPortId(group), width: 0, height: 0,
                    layoutOptions: { 'elk.port.side': port.side, 'elk.port.borderOffset': '0' },
                })),
            ],
            children: node.children.map(toElkNode),
        };
        if (node.regions) {
            // Regions one after the other along the flow: hidden edges keep them in consecutive layers.
            node.children.slice(1).forEach((child, i) => regionEdges.push({
                id: `${node.id}#region${i}`, sources: [node.children[i].id], targets: [child.id],
            }));
        }
        return elk;
    }

    /** A lane container: its size from the lane layout, its lanes and their contents left out of ELK. */
    function laneContainer(node: GraphNode, measure: NodeMeasure): ElkNode {
        const lanes = node.children.map(lane => {
            const laneMeasure = measureNode(lane, measurer, metrics);
            measures.set(lane.id, laneMeasure);
            return {
                id: lane.id,
                headerWidth: laneMeasure.width,
                headerHeight: laneMeasure.headerHeight,
                nodes: lane.children.map(child => {
                    const childMeasure = measureNode(child, measurer, metrics);
                    measures.set(child.id, childMeasure);
                    return { id: child.id, width: childMeasure.width, height: childMeasure.height };
                }),
            };
        });
        const endOf = (id: string): string => ownerOfPort.get(id) ?? id;
        const edges = graph.edges.filter(edge => laneEdge(edge) === node.id).map(edge => {
            const measured = edge.labels.map(label => measureLines(measurer, label.lines));
            edgeLabels.set(edge.id, measured);
            return {
                id: edge.id, source: endOf(edge.source), target: endOf(edge.target),
                labels: measured.map(lines => ({ width: Math.ceil(blockWidth(lines)) + 4, height: blockHeight(lines) })),
            };
        });
        const layout = layoutLanes(lanes, edges, {
            top: measure.headerHeight,
            padding: metrics.nestedPadding,
            lanePadding: metrics.nestedPadding,
            rowGap: Math.max(36, Math.round(metrics.layerSpacing * 0.9)),
            nodeGap: metrics.nodeSpacing / 2,
            edgeSpacing: metrics.edgeSpacing + 4,
            minWidth: measure.width,
        });
        laneLayouts.set(node.id, layout);
        return {
            id: node.id,
            width: layout.width,
            height: layout.height,
            layoutOptions: {
                'elk.nodeSize.constraints': node.ports.length ? 'MINIMUM_SIZE PORTS' : 'MINIMUM_SIZE',
                'elk.nodeSize.minimum': `(${layout.width},${layout.height})`,
                'elk.portConstraints': 'FIXED_SIDE',
                'elk.portLabels.placement': 'OUTSIDE',
            },
            ports: elkPortsOf(node, false),
        };
    }

    /**
     * ELK ports of a node. A port with nested ports becomes its nested ports,
     * kept together in a fixed order (clockwise: top, right, bottom, left)
     * and set out on the bar's outer edge, plus an anchor for edges to the
     * port itself.
     */
    function elkPortsOf(node: GraphNode, fixedOrder: boolean): ElkPort[] {
        const order: Record<PortSide, number> = { top: 0, right: 1, bottom: 2, left: 3 };
        const clockwise = (ports: readonly GraphPort[]): GraphPort[] => {
            const sorted = [...ports].sort((a, b) => order[a.side] - order[b.side]);
            return [...sorted.filter(p => p.side === 'top' || p.side === 'right'),
                ...sorted.filter(p => p.side === 'bottom' || p.side === 'left').reverse()];
        };
        const result: ElkPort[] = [];
        for (const port of fixedOrder ? clockwise(node.ports) : node.ports) {
            if (!port.ports.length) {
                result.push(toElkPort(port, port.labelInside ? undefined : -sizeOf(port) / 2, !port.labelInside, result.length));
                continue;
            }
            portLabels.set(port.id, measureLines(measurer, port.label));
            const nested = port.side === 'bottom' || port.side === 'left' ? [...port.ports].reverse() : port.ports;
            const offset = barWidth / 2 - metrics.portSize / 2;
            nested.forEach((child, i) => {
                if (i === Math.floor(nested.length / 2) && endpoints.has(port.id)) {
                    result.push({ id: port.id, width: 0, height: 0, layoutOptions: { 'elk.port.side': SIDES[port.side], 'elk.port.borderOffset': String(barWidth / 2), 'elk.port.index': String(result.length) } });
                }
                result.push(toElkPort(child, offset, true, result.length));
            });
        }
        return result;
    }

    /** Room between ports: for labels below them, and for a bar's name along its nested ports. */
    function portSpacing(node: GraphNode, labelsBelow: boolean): number {
        let spacing = labelsBelow ? metrics.portSize + portLabelHeight : metrics.portSize;
        for (const bar of node.ports.filter(port => port.ports.length > 1)) {
            const label = Math.ceil(blockWidth(measureLines(measurer, bar.label))) + 12;
            const n = bar.ports.length;
            spacing = Math.max(spacing, Math.ceil((label - n * metrics.portSize) / (n - 1)));
        }
        return spacing;
    }

    function sizeOf(port: GraphPort): number {
        return port.production.startsWith('proxy') ? Math.round(metrics.portSize * 0.7) : metrics.portSize;
    }

    function toElkPort(port: GraphPort, borderOffset: number | undefined, elkLabel: boolean, index: number): ElkPort {
        const lines = measureLines(measurer, port.label);
        portLabels.set(port.id, lines);
        const size = sizeOf(port);
        return {
            id: port.id,
            width: size,
            height: size,
            layoutOptions: {
                'elk.port.side': SIDES[port.side],
                'elk.port.borderOffset': String(borderOffset ?? -size / 2),
                'elk.port.index': String(index),
            },
            labels: elkLabel && lines.length ? [{ text: lines.map(l => l.line.segments.map(s => s.text).join('')).join('\n'), width: blockWidth(lines), height: blockHeight(lines) }] : [],
        };
    }

    function toElkEdge(edge: GraphEdge): ElkExtendedEdge {
        const measured = edge.labels.map(label => measureLines(measurer, label.lines));
        edgeLabels.set(edge.id, measured);
        const targetEnd = edge.targetGroup && groupPorts.has(edge.targetGroup) ? groupPortId(edge.targetGroup)
            : diamondEnds.edges.get(edge.id)?.target ?? edge.target;
        // A segment of an n-ary connection leaves its dot from the side facing its end.
        const sourceEnd = edge.production === 'n-ary-segment' ? `${edge.source}#${edge.layoutReversed ? 'in' : 'out'}`
            : diamondEnds.edges.get(edge.id)?.source ?? edge.source;
        const [source, target] = edge.layoutReversed ? [targetEnd, sourceEnd] : [sourceEnd, targetEnd];
        return {
            id: edge.id,
            sources: [source],
            targets: [target],
            labels: edge.labels.map((label, i): ElkLabel => ({
                id: `${edge.id}#label${i}`,
                text: label.lines.map(lineText).join('\n'),
                // A connection carrying flows keeps room for their glyphs beside the label (scene.ts flowGlyph).
                width: Math.max(Math.ceil(blockWidth(measured[i])) + 4, label.placement === 'center' && edge.flows?.length ? 24 + 20 * edge.flows.length : 0),
                height: blockHeight(measured[i]),
                layoutOptions: {
                    'elk.edgeLabels.placement': label.placement === 'center' ? 'CENTER'
                        : (label.placement === 'source') !== edge.layoutReversed ? 'TAIL' : 'HEAD',
                },
            })),
        };
    }

    if (options.wrap || options.pack) arrange(root, options);
    const result = await options.elk.layout(root);
    const elkById = new Map<string, ElkNode>();
    const elkEdges = new Map<string, ElkExtendedEdge>();
    const index = (node: ElkNode): void => {
        elkById.set(node.id, node);
        for (const edge of node.edges ?? []) elkEdges.set(edge.id, edge);
        for (const child of node.children ?? []) index(child);
    };
    index(result);

    // Overlay edges, routed into the finished layout (in ELK coordinates).
    const parentOf = new Map<string, string>();
    const collectParents = (node: GraphNode): void => node.children.forEach(child => {
        parentOf.set(child.id, node.id);
        collectParents(child);
    });
    graph.nodes.forEach(collectParents);
    const elkBox = (id: string): Box | undefined => {
        const elk = elkById.get(id);
        return elk ? { x: elk.x ?? 0, y: elk.y ?? 0, width: elk.width ?? 0, height: elk.height ?? 0 } : undefined;
    };
    const ancestors = (id: string): Set<string> => {
        const result = new Set<string>([id]);
        for (let current = parentOf.get(id); current; current = parentOf.get(current)) result.add(current);
        return result;
    };
    const overlayRoutes = new Map<string, { points: Point[]; labels: { box: Box; lines: MeasuredLine[] }[] }>();
    const placedLabels: Box[] = [];
    graph.edges.filter(edge => edge.overlay).forEach((edge, slot) => {
        const source = elkBox(edge.source);
        const target = elkBox(edge.target);
        if (!source || !target) return;
        const ends = new Set([...ancestors(edge.source), ...ancestors(edge.target)]);
        const obstacles = [...elkById.keys()].filter(id => id !== '__root__' && !ends.has(id)).map(elkBox).filter((b): b is Box => !!b);
        const measured = edge.labels.map(label => measureLines(measurer, label.lines));
        const size = (lines: MeasuredLine[]) => ({ width: Math.ceil(blockWidth(lines)) + 4, height: blockHeight(lines) });
        // The route leaves room for the middle labels; end labels (multiplicities) go beside the end they belong to.
        const middle = edge.labels.map((label, i) => i).filter(i => edge.labels[i].placement === 'center');
        const route = routeOverlayEdge(source, target, {
            obstacles, slot, spacing: metrics.edgeNodeSpacing, labelObstacles: placedLabels,
            labels: middle.map(i => size(measured[i])),
        });
        const boxes: Box[] = [];
        middle.forEach((i, k) => { boxes[i] = route.labels[k]; });
        placedLabels.push(...route.labels);
        edge.labels.forEach((label, i) => {
            if (label.placement === 'center') return;
            const { width, height } = size(measured[i]);
            boxes[i] = endLabel(route.points, label.placement === 'source', width, height, [...obstacles, ...placedLabels]);
            placedLabels.push(boxes[i]);
        });
        overlayRoutes.set(edge.id, { points: route.points, labels: measured.map((lines, i) => ({ box: boxes[i], lines })) });
    });
    // Content bounds, including overlay routes that leave the laid-out area.
    let minX = 0;
    let minY = 0;
    let maxX = result.width ?? 0;
    let maxY = result.height ?? 0;
    for (const route of overlayRoutes.values()) {
        for (const p of route.points) {
            minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
            maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
        }
        for (const { box } of route.labels) {
            minX = Math.min(minX, box.x); minY = Math.min(minY, box.y);
            maxX = Math.max(maxX, box.x + box.width); maxY = Math.max(maxY, box.y + box.height);
        }
    }

    // Content offset inside the view frame: frame padding plus the name tab.
    const frameMeasure = measureFrame(graph, measurer, metrics);
    const offsetX = metrics.framePadding - minX;
    const offsetY = frameMeasure.contentTop - minY;
    const shift = (p: { x?: number; y?: number }): Point => ({ x: (p.x ?? 0) + offsetX, y: (p.y ?? 0) + offsetY });


    const laidOutNode = (node: GraphNode): LaidOutNode => {
        const elk = elkById.get(node.id);
        const origin = shift(elk ?? {});
        const box = { x: origin.x, y: origin.y, width: elk?.width ?? 0, height: elk?.height ?? 0 };
        const elkPort = (id: string): ElkPort | undefined => elk?.ports?.find(p => p.id === id);
        const ports = node.ports.map(port => laidOutPort(port, elkPort, box));
        const measure = measures.get(node.id) ?? measureNode(node, measurer, metrics);
        const elkLabel = elk?.labels?.[0];
        const label = elkLabel && measure.header.length ? {
            box: { ...shift(elkLabel), width: elkLabel.width ?? 0, height: elkLabel.height ?? 0 },
            lines: measure.header,
        } : undefined;
        const lanes = laneLayouts.get(node.id);
        const children = lanes ? node.children.map(lane => laneNode(lane, lanes, origin)) : node.children.map(laidOutNode);
        return { node, box, measure, children, ports, ...(label ? { label } : {}) };
    };
    const laidOutPort = (port: GraphPort, elkPort: (id: string) => ElkPort | undefined, node: Box): LaidOutPort => {
        const lines = portLabels.get(port.id) ?? [];
        if (port.ports.length) {
            // The bar straddles the boundary; its nested ports sit on its outer edge.
            const nested = port.ports.map(child => laidOutPort(child, elkPort, node));
            const vertical = port.side === 'left' || port.side === 'right';
            const pad = 4;
            const from = Math.min(...nested.map(n => vertical ? n.box.y : n.box.x)) - pad;
            const to = Math.max(...nested.map(n => vertical ? n.box.y + n.box.height : n.box.x + n.box.width)) + pad;
            const across = port.side === 'left' ? node.x : port.side === 'right' ? node.x + node.width : port.side === 'top' ? node.y : node.y + node.height;
            const box = vertical
                ? { x: across - barWidth / 2, y: from, width: barWidth, height: to - from }
                : { x: from, y: across - barWidth / 2, width: to - from, height: barWidth };
            return { port, box, side: port.side, label: lines.length ? { box, lines } : undefined, ports: nested };
        }
        const elk = elkPort(port.id);
        const origin = shift(elk ?? {});
        const box = { x: origin.x, y: origin.y, width: elk?.width ?? metrics.portSize, height: elk?.height ?? metrics.portSize };
        if (!lines.length) return { port, box, side: port.side, label: undefined, ports: [] };
        const labelBox = portLabelBox(port.side, !!port.labelInside, box, node, Math.ceil(blockWidth(lines)), blockHeight(lines));
        return { port, box, side: port.side, label: { box: labelBox, lines }, ports: [] };
    };
    /** A lane and its nodes, placed by the lane layout relative to the container's origin. */
    const laneNode = (lane: GraphNode, layout: LaneLayout, origin: Point): LaidOutNode => {
        const at = (box: Box | undefined): Box => box
            ? { x: origin.x + box.x, y: origin.y + box.y, width: box.width, height: box.height }
            : { x: origin.x, y: origin.y, width: 0, height: 0 };
        const leaf = (child: GraphNode): LaidOutNode => {
            const box = at(layout.nodes.get(child.id));
            return {
                node: child, box, measure: measures.get(child.id) ?? measureNode(child, measurer, metrics),
                children: [], ports: sidePorts(child, box),
            };
        };
        return {
            node: lane, box: at(layout.lanes.get(lane.id)), measure: measures.get(lane.id) ?? measureNode(lane, measurer, metrics),
            children: lane.children.map(leaf), ports: [],
        };
    };
    /** Pins of a node placed by the lane layout: evenly along their side, straddling it. */
    const sidePorts = (node: GraphNode, box: Box): LaidOutPort[] => {
        const result: LaidOutPort[] = [];
        for (const side of ['left', 'right', 'top', 'bottom'] as const) {
            const ports = node.ports.filter(port => port.side === side);
            ports.forEach((port, i) => {
                const size = metrics.portSize;
                const t = (i + 1) / (ports.length + 1);
                const vertical = side === 'left' || side === 'right';
                const cx = vertical ? (side === 'left' ? box.x : box.x + box.width) : box.x + t * box.width;
                const cy = vertical ? box.y + t * box.height : (side === 'top' ? box.y : box.y + box.height);
                const portBox = { x: cx - size / 2, y: cy - size / 2, width: size, height: size };
                const lines = measureLines(measurer, port.label);
                const labelBox = lines.length ? {
                    x: side === 'left' ? portBox.x - 3 - blockWidth(lines) : portBox.x + size + 3,
                    y: portBox.y - blockHeight(lines), width: Math.ceil(blockWidth(lines)), height: blockHeight(lines),
                } : undefined;
                result.push({ port, box: portBox, side, label: labelBox && { box: labelBox, lines }, ports: [] });
            });
        }
        return result;
    };
    const nodes = graph.nodes.map(laidOutNode);

    const edges: LaidOutEdge[] = graph.edges.map(edge => {
        const container = laneEdge(edge);
        const laneRoute = container ? laneLayouts.get(container)?.edges.get(edge.id) : undefined;
        if (container) {
            const elk = elkById.get(container);
            const at = (p: Point): Point => shift({ x: (elk?.x ?? 0) + p.x, y: (elk?.y ?? 0) + p.y });
            const measured = edgeLabels.get(edge.id) ?? [];
            return {
                edge,
                points: (laneRoute?.points ?? []).map(at),
                labels: edge.labels.map((label, i) => {
                    const box = laneRoute?.labels[i] ?? { x: 0, y: 0, width: 0, height: 0 };
                    return { label, box: { ...box, ...at(box) }, lines: measured[i] ?? [] };
                }),
                jumps: [],
            };
        }
        const overlay = overlayRoutes.get(edge.id);
        if (overlay) {
            return {
                edge,
                points: overlay.points.map(shift),
                labels: edge.labels.map((label, i) => ({ label, box: { ...overlay.labels[i].box, ...shift(overlay.labels[i].box) }, lines: overlay.labels[i].lines })),
                jumps: [],
            };
        }
        const elk = elkEdges.get(edge.id);
        const section = elk?.sections?.[0];
        let points: Point[] = section
            ? [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map(shift)
            : [];
        if (edge.layoutReversed) points = points.reverse();
        const measured = edgeLabels.get(edge.id) ?? [];
        const labels = edge.labels.map((label, i): LaidOutLabel => {
            const elkLabel = elk?.labels?.[i];
            const origin = shift(elkLabel ?? {});
            return {
                label,
                box: { x: origin.x, y: origin.y, width: elkLabel?.width ?? 0, height: elkLabel?.height ?? 0 },
                lines: measured[i] ?? [],
            };
        });
        return { edge, points: dedupe(straighten(points)), labels, jumps: [] };
    });

    const withJumps = options.lineJumps === false || metrics.lineJumpRadius <= 0
        ? edges
        : (() => {
            const jumps = findLineJumps(edges.map(e => e.points), metrics.lineJumpRadius);
            return edges.map((edge, i) => ({ ...edge, jumps: jumps[i] }));
        })();

    // Frame around the content, wide enough for the tab and the info compartments.
    const { frame, margin } = frameAround(frameMeasure, maxX - minX, maxY - minY, metrics);
    return placed(graph, frame, nodes, withJumps, margin);
}

interface FrameMeasure {
    readonly tab: { readonly width: number; readonly height: number; readonly lines: readonly MeasuredLine[] };
    readonly infoTop?: { readonly width: number; readonly height: number; readonly lines: readonly MeasuredLine[] };
    readonly infoBottom?: { readonly width: number; readonly height: number; readonly lines: readonly MeasuredLine[] };
    /** Where the content starts inside the frame: below the name tab and the top-right info compartment. */
    readonly contentTop: number;
}

/** Sizes of the view frame's name tab and info compartments (Table 25). */
export function measureFrame(graph: DiagramGraph, measurer: TextMeasurer, metrics: LayoutMetrics): FrameMeasure {
    const block = (text: readonly TextLine[]): FrameMeasure['tab'] | undefined => {
        const lines = measureLines(measurer, text, metrics.frameTabPaddingY);
        return lines.length ? {
            width: Math.ceil(blockWidth(lines) + 2 * metrics.frameTabPaddingX),
            height: Math.ceil(blockHeight(lines) + 2 * metrics.frameTabPaddingY),
            lines,
        } : undefined;
    };
    const tab = block(graph.frame.tab) ?? { width: 2 * metrics.frameTabPaddingX, height: 2 * metrics.frameTabPaddingY, lines: [] };
    const infoTop = block(graph.frame.infoTopRight);
    const infoBottom = block(graph.frame.infoBottomRight);
    return { tab, infoTop, infoBottom, contentTop: Math.max(tab.height, infoTop?.height ?? 0) + metrics.framePadding };
}

/** The view frame around content of this size, and the margin around the frame. */
export function frameAround(measure: FrameMeasure, contentWidth: number, contentHeight: number, metrics: LayoutMetrics): { frame: LaidOutFrame; margin: number } {
    const { tab, infoTop, infoBottom } = measure;
    const frameWidth = Math.ceil(Math.max(
        contentWidth + 2 * metrics.framePadding,
        tab.width + (infoTop ? infoTop.width + metrics.framePadding : 0),
        infoBottom ? infoBottom.width + metrics.framePadding : 0,
    ));
    const frameHeight = Math.ceil(measure.contentTop + contentHeight + metrics.framePadding + (infoBottom ? infoBottom.height : 0));
    const margin = 1;
    const size = (b: { width: number; height: number }): { width: number; height: number } => ({ width: b.width, height: b.height });
    const frame: LaidOutFrame = {
        box: { x: margin, y: margin, width: frameWidth, height: frameHeight },
        tab: { box: { x: margin, y: margin, ...size(tab) }, lines: tab.lines },
        infoTopRight: infoTop ? {
            box: { x: margin + frameWidth - infoTop.width, y: margin, ...size(infoTop) }, lines: infoTop.lines,
        } : undefined,
        infoBottomRight: infoBottom ? {
            box: { x: margin + frameWidth - infoBottom.width, y: margin + frameHeight - infoBottom.height, ...size(infoBottom) },
            lines: infoBottom.lines,
        } : undefined,
    };
    return { frame, margin };
}

/** The diagram with its nodes and edges, in frame coordinates, moved by the margin around the frame. */
export function placed(graph: DiagramGraph, frame: LaidOutFrame, nodes: readonly LaidOutNode[], edges: readonly LaidOutEdge[], margin: number): LaidOutDiagram {
    const moved = (p: Point): Point => ({ x: p.x + margin, y: p.y + margin });
    const moveBox = (b: Box): Box => ({ ...b, ...moved(b) });
    const moveNode = (n: LaidOutNode): LaidOutNode => ({
        ...n, box: moveBox(n.box), children: n.children.map(moveNode), ports: n.ports.map(movePort),
        ...(n.label ? { label: { ...n.label, box: moveBox(n.label.box) } } : {}),
    });
    const movePort = (p: LaidOutPort): LaidOutPort => ({
        ...p, box: moveBox(p.box), label: p.label && { ...p.label, box: moveBox(p.label.box) }, ports: p.ports.map(movePort),
    });
    return {
        graph,
        frame,
        nodes: nodes.map(moveNode),
        edges: edges.map(e => ({
            ...e,
            points: e.points.map(moved),
            labels: e.labels.map(l => ({ ...l, box: moveBox(l.box) })),
            jumps: e.jumps.map(j => ({ ...j, ...moved(j) })),
        })),
        width: frame.box.width + 2 * margin,
        height: frame.box.height + 2 * margin,
    };
}

function lineText(value: TextLine): string {
    return value.segments.map(s => s.text).join('');
}

/**
 * A segment ELK leaves a fraction of a pixel off the vertical or horizontal
 * (ports centred on boxes of odd sizes) is made straight.
 */
function straighten(points: Point[]): Point[] {
    const result = points.map(point => ({ ...point }));
    for (let i = 1; i < result.length; i++) {
        const a = result[i - 1];
        const b = result[i];
        const dx = Math.abs(b.x - a.x);
        const dy = Math.abs(b.y - a.y);
        if (dx > 0 && dx < 1 && dy >= 1) b.x = a.x;
        else if (dy > 0 && dy < 1 && dx >= 1) b.y = a.y;
    }
    return result;
}

function dedupe(points: Point[]): Point[] {
    return points.filter((p, i) => i === 0 || Math.abs(p.x - points[i - 1].x) > 0.01 || Math.abs(p.y - points[i - 1].y) > 0.01);
}

/**
 * Where the name of a port without nested ports goes: outside the node,
 * beside the port and above its centre line, clear of an edge leaving the
 * port (ELK reserves the room); or below the port, inside the node, for a
 * port of a part with a graphical compartment (Table 9).
 */
export function portLabelBox(side: PortSide, inside: boolean, box: Box, node: Box, width: number, height: number): Box {
    const gap = 3;
    if (inside) {
        return side === 'left' ? { x: node.x + box.width / 2 + gap, y: box.y + box.height + 1, width, height }
            : side === 'right' ? { x: node.x + node.width - box.width / 2 - gap - width, y: box.y + box.height + 1, width, height }
                : side === 'top' ? { x: box.x + box.width + gap, y: node.y + box.height / 2 + 1, width, height }
                    : { x: box.x + box.width + gap, y: node.y + node.height - box.height / 2 - 1 - height, width, height };
    }
    const cy = box.y + box.height / 2 - height - 1;
    return side === 'left' ? { x: box.x - gap - width, y: cy, width, height }
        : side === 'right' ? { x: box.x + box.width + gap, y: cy, width, height }
            : side === 'top' ? { x: box.x + box.width + gap, y: box.y - height, width, height }
                : { x: box.x + box.width + gap, y: box.y + box.height, width, height };
}

type Side = 'NORTH' | 'SOUTH' | 'EAST' | 'WEST';

/**
 * Ports on the vertices of decision and merge diamonds (8.2.3.17), so that
 * their edges leave or arrive from separate vertices instead of running in
 * parallel from one: a decision takes its flow in at the vertex facing the
 * previous layer and sends its branches from the side vertices first, then
 * from the far vertex; a merge mirrors that. A diamond with one edge each way
 * keeps the straight-through vertices.
 */
function diamondPorts(graph: DiagramGraph, direction: 'DOWN' | 'RIGHT'): {
    nodes: Map<string, Side[]>;
    edges: Map<string, { source?: string; target?: string }>;
} {
    const nodes = new Map<string, Side[]>();
    const edges = new Map<string, { source?: string; target?: string }>();
    const [back, ahead, sideA, sideB]: Side[] = direction === 'DOWN' ? ['NORTH', 'SOUTH', 'WEST', 'EAST'] : ['WEST', 'EAST', 'NORTH', 'SOUTH'];
    /** Vertices for n edges on the branching side: the two side vertices, the far one between them. */
    const branching = (n: number): Side[] => n === 1 ? [ahead] : n === 2 ? [sideA, sideB] : [sideA, ahead, sideB];
    const visit = (node: GraphNode): void => {
        node.children.forEach(visit);
        if (node.production !== 'decision-node' && node.production !== 'merge-node') return;
        const drawn = graph.edges.filter(edge => !edge.overlay && !edge.layoutReversed);
        const outgoing = drawn.filter(edge => edge.source === node.id);
        const incoming = drawn.filter(edge => edge.target === node.id);
        const decision = node.production === 'decision-node';
        const fanned = decision ? outgoing : incoming;
        const single = decision ? incoming : outgoing;
        if (fanned.length < 2 || fanned.length > 3 || single.length > 1) return;
        const vertices = branching(fanned.length);
        const singleSide = decision ? back : ahead;
        nodes.set(node.id, [...new Set([...vertices, ...(single.length ? [singleSide] : [])])]);
        const port = (side: Side): string => `${node.id}#${side}`;
        fanned.forEach((edge, i) => {
            const ends = edges.get(edge.id) ?? {};
            edges.set(edge.id, decision ? { ...ends, source: port(vertices[i]) } : { ...ends, target: port(vertices[i]) });
        });
        for (const edge of single) {
            const ends = edges.get(edge.id) ?? {};
            edges.set(edge.id, decision ? { ...ends, target: port(singleSide) } : { ...ends, source: port(singleSide) });
        }
    };
    graph.nodes.forEach(visit);
    return { nodes, edges };
}

/** A symbol's name above it, or beside it when an edge meets the top vertex of a diamond. */
function symbolLabelPlacement(usedSides: readonly Side[] | undefined): string {
    const free = (side: Side): boolean => !usedSides?.includes(side);
    if (free('NORTH')) return 'OUTSIDE V_TOP H_CENTER';
    if (free('EAST')) return 'OUTSIDE V_CENTER H_RIGHT';
    if (free('WEST')) return 'OUTSIDE V_CENTER H_LEFT';
    if (free('SOUTH')) return 'OUTSIDE V_BOTTOM H_CENTER';
    return 'OUTSIDE V_TOP H_LEFT';
}
