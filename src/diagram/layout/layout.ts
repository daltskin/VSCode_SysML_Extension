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
import type { DiagramGraph, EdgeLabel, GraphEdge, GraphNode, GraphPort, PortSide } from '../views/graph';
import { findLineJumps, type LineJump } from './lineJumps';
import { routeOverlayEdge } from './overlayRouter';

/** Room an end marker takes on an edge before its first bend. */
const MARKER_CLEARANCE = 16;
import { blockHeight, blockWidth, measureLines, measureNode, type MeasuredLine, type NodeMeasure } from './measure';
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
}

const SIDES: Readonly<Record<PortSide, string>> = { left: 'WEST', right: 'EAST', top: 'NORTH', bottom: 'SOUTH' };

export async function layoutDiagram(graph: DiagramGraph, options: LayoutOptions): Promise<LaidOutDiagram> {
    const { measurer, metrics } = options;
    const measures = new Map<string, NodeMeasure>();
    const portLabels = new Map<string, MeasuredLine[]>();
    const edgeLabels = new Map<string, MeasuredLine[][]>();

    // General views (tree and nested, Table 25) grow downwards; flows and interconnections to the right.
    const direction = graph.layout === 'tree' || graph.layout === 'nested' ? 'DOWN' : 'RIGHT';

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
    /** Width of the bar of a port with nested ports (Table 9 "Part with Ports"): room for its vertical label. */
    const barWidth = Math.max(metrics.portSize, portLabelHeight + 6);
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
            'elk.spacing.nodeNode': String(metrics.nodeSpacing),
            'elk.layered.spacing.nodeNodeBetweenLayers': String(metrics.layerSpacing),
            'elk.spacing.edgeEdge': String(metrics.edgeSpacing),
            'elk.layered.spacing.edgeEdgeBetweenLayers': String(metrics.edgeSpacing),
            'elk.spacing.edgeNode': String(metrics.edgeNodeSpacing),
            // Bends keep clear of end markers too (diamond 16, triangle with dots up to 22).
            'elk.layered.spacing.edgeNodeBetweenLayers': String(metrics.edgeNodeSpacing + MARKER_CLEARANCE),
            'elk.spacing.edgeLabel': '4',
            'elk.spacing.labelNode': '6',
            'elk.spacing.portPort': String(metrics.portSize),
            'elk.padding': '[top=0,left=0,bottom=0,right=0]',
        },
        children: graph.nodes.map(toElkNode),
        edges: graph.edges.filter(edge => !edge.overlay).map(toElkEdge),
    };

    function toElkNode(node: GraphNode): ElkNode {
        const measure = measureNode(node, measurer, metrics);
        measures.set(node.id, measure);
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
        const minHeight = Math.max(measure.height, insideHeight, barLength ? measure.headerHeight / 2 + barLength + metrics.portSize : 0);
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
                    // Ports stay clear of the name compartment, and of each other's labels.
                    'elk.spacing.portsSurrounding': `[top=${measure.headerHeight},left=${metrics.portSize},bottom=${inside.length ? portLabelHeight + 4 : 4},right=${metrics.portSize}]`,
                    'elk.spacing.portPort': String(portSpacing(node, inside.length > 0)),
                } : {}),
                ...(compound ? {
                    'elk.padding': `[top=${measure.height + metrics.nestedPadding / 2},left=${Math.max(metrics.nestedPadding, left + metrics.portSize)},bottom=${metrics.nestedPadding},right=${Math.max(metrics.nestedPadding, right + metrics.portSize)}]`,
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
        return elk;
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
        const targetEnd = edge.targetGroup && groupPorts.has(edge.targetGroup) ? groupPortId(edge.targetGroup) : edge.target;
        const [source, target] = edge.layoutReversed ? [targetEnd, edge.source] : [edge.source, targetEnd];
        return {
            id: edge.id,
            sources: [source],
            targets: [target],
            labels: edge.labels.map((label, i): ElkLabel => ({
                id: `${edge.id}#label${i}`,
                text: label.lines.map(lineText).join('\n'),
                width: Math.ceil(blockWidth(measured[i])) + 4,
                height: blockHeight(measured[i]),
                layoutOptions: {
                    'elk.edgeLabels.placement': label.placement === 'center' ? 'CENTER'
                        : (label.placement === 'source') !== edge.layoutReversed ? 'TAIL' : 'HEAD',
                },
            })),
        };
    }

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
        const route = routeOverlayEdge(source, target, {
            obstacles, slot, spacing: metrics.edgeNodeSpacing, labelObstacles: placedLabels,
            labels: measured.map(lines => ({ width: Math.ceil(blockWidth(lines)) + 4, height: blockHeight(lines) })),
        });
        placedLabels.push(...route.labels);
        overlayRoutes.set(edge.id, { points: route.points, labels: measured.map((lines, i) => ({ box: route.labels[i], lines })) });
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
    const tabLines = measureLines(measurer, graph.frame.tab, metrics.frameTabPaddingY);
    const tabBox = {
        width: Math.ceil(blockWidth(tabLines) + 2 * metrics.frameTabPaddingX),
        height: Math.ceil(blockHeight(tabLines) + 2 * metrics.frameTabPaddingY),
    };
    const infoTopLines = measureLines(measurer, graph.frame.infoTopRight, metrics.frameTabPaddingY);
    const infoBottomLines = measureLines(measurer, graph.frame.infoBottomRight, metrics.frameTabPaddingY);
    const infoTopBox = infoTopLines.length ? {
        width: Math.ceil(blockWidth(infoTopLines) + 2 * metrics.frameTabPaddingX),
        height: Math.ceil(blockHeight(infoTopLines) + 2 * metrics.frameTabPaddingY),
    } : undefined;
    const infoBottomBox = infoBottomLines.length ? {
        width: Math.ceil(blockWidth(infoBottomLines) + 2 * metrics.frameTabPaddingX),
        height: Math.ceil(blockHeight(infoBottomLines) + 2 * metrics.frameTabPaddingY),
    } : undefined;
    // Content starts below the name tab and the top-right info compartment.
    const offsetX = metrics.framePadding - minX;
    const offsetY = Math.max(tabBox.height, infoTopBox?.height ?? 0) + metrics.framePadding - minY;
    const shift = (p: { x?: number; y?: number }): Point => ({ x: (p.x ?? 0) + offsetX, y: (p.y ?? 0) + offsetY });


    const laidOutNode = (node: GraphNode): LaidOutNode => {
        const elk = elkById.get(node.id);
        const origin = shift(elk ?? {});
        const box = { x: origin.x, y: origin.y, width: elk?.width ?? 0, height: elk?.height ?? 0 };
        const elkPort = (id: string): ElkPort | undefined => elk?.ports?.find(p => p.id === id);
        const ports = node.ports.map(port => laidOutPort(port, elkPort, box));
        const measure = measures.get(node.id) ?? measureNode(node, measurer, metrics);
        return { node, box, measure, children: node.children.map(laidOutNode), ports };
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
        if (port.labelInside && lines.length) {
            // Below the port, inside the node (Table 9, "Part with Graphical Compartment").
            const width = Math.ceil(blockWidth(lines));
            const height = blockHeight(lines);
            const gap = 3;
            const labelBox = port.side === 'left' ? { x: node.x + box.width / 2 + gap, y: box.y + box.height + 1, width, height }
                : port.side === 'right' ? { x: node.x + node.width - box.width / 2 - gap - width, y: box.y + box.height + 1, width, height }
                    : port.side === 'top' ? { x: box.x + box.width + gap, y: node.y + box.height / 2 + 1, width, height }
                        : { x: box.x + box.width + gap, y: node.y + node.height - box.height / 2 - 1 - height, width, height };
            return { port, box, side: port.side, label: { box: labelBox, lines }, ports: [] };
        }
        if (!lines.length) return { port, box, side: port.side, label: undefined, ports: [] };
        // Outside the node, beside the port and above its centre line, clear of
        // an edge leaving the port (ELK reserved the room).
        const width = Math.ceil(blockWidth(lines));
        const height = blockHeight(lines);
        const gap = 3;
        const cy = box.y + box.height / 2 - height - 1;
        const labelBox = port.side === 'left' ? { x: box.x - gap - width, y: cy, width, height }
            : port.side === 'right' ? { x: box.x + box.width + gap, y: cy, width, height }
                : port.side === 'top' ? { x: box.x + box.width + gap, y: box.y - height, width, height }
                    : { x: box.x + box.width + gap, y: box.y + box.height, width, height };
        return { port, box, side: port.side, label: { box: labelBox, lines }, ports: [] };
    };
    const nodes = graph.nodes.map(laidOutNode);

    const edges: LaidOutEdge[] = graph.edges.map(edge => {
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
        return { edge, points: dedupe(points), labels, jumps: [] };
    });

    const withJumps = options.lineJumps === false || metrics.lineJumpRadius <= 0
        ? edges
        : (() => {
            const jumps = findLineJumps(edges.map(e => e.points), metrics.lineJumpRadius);
            return edges.map((edge, i) => ({ ...edge, jumps: jumps[i] }));
        })();

    // Frame around the content, wide enough for the tab and the info compartments.
    const contentWidth = maxX - minX;
    const contentHeight = maxY - minY;
    const frameWidth = Math.ceil(Math.max(
        contentWidth + 2 * metrics.framePadding,
        tabBox.width + (infoTopBox ? infoTopBox.width + metrics.framePadding : 0),
        infoBottomBox ? infoBottomBox.width + metrics.framePadding : 0,
    ));
    const frameHeight = Math.ceil(offsetY + contentHeight + metrics.framePadding + (infoBottomBox ? infoBottomBox.height : 0));
    const margin = 1;
    const frame: LaidOutFrame = {
        box: { x: margin, y: margin, width: frameWidth, height: frameHeight },
        tab: { box: { x: margin, y: margin, ...tabBox }, lines: tabLines },
        infoTopRight: infoTopBox ? {
            box: { x: margin + frameWidth - infoTopBox.width, y: margin, ...infoTopBox }, lines: infoTopLines,
        } : undefined,
        infoBottomRight: infoBottomBox ? {
            box: { x: margin + frameWidth - infoBottomBox.width, y: margin + frameHeight - infoBottomBox.height, ...infoBottomBox },
            lines: infoBottomLines,
        } : undefined,
    };
    const moved = (p: Point): Point => ({ x: p.x + margin, y: p.y + margin });
    const moveBox = (b: Box): Box => ({ ...b, ...moved(b) });
    const moveNode = (n: LaidOutNode): LaidOutNode => ({
        ...n, box: moveBox(n.box), children: n.children.map(moveNode), ports: n.ports.map(movePort),
    });
    const movePort = (p: LaidOutPort): LaidOutPort => ({
        ...p, box: moveBox(p.box), label: p.label && { ...p.label, box: moveBox(p.label.box) }, ports: p.ports.map(movePort),
    });
    return {
        graph,
        frame,
        nodes: nodes.map(moveNode),
        edges: withJumps.map(e => ({
            ...e,
            points: e.points.map(moved),
            labels: e.labels.map(l => ({ ...l, box: moveBox(l.box) })),
            jumps: e.jumps.map(j => ({ ...j, ...moved(j) })),
        })),
        width: frameWidth + 2 * margin,
        height: frameHeight + 2 * margin,
    };
}

function lineText(value: TextLine): string {
    return value.segments.map(s => s.text).join('');
}

function dedupe(points: Point[]): Point[] {
    return points.filter((p, i) => i === 0 || Math.abs(p.x - points[i - 1].x) > 0.01 || Math.abs(p.y - points[i - 1].y) > 0.01);
}

