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
        const elk: ElkNode = {
            id: node.id,
            layoutOptions: {
                'elk.portConstraints': 'FIXED_SIDE',
                'elk.portLabels.placement': node.ports.some(p => p.labelInside) ? 'INSIDE' : 'OUTSIDE',
                'elk.nodeSize.constraints': compound ? 'MINIMUM_SIZE PORTS' : 'MINIMUM_SIZE PORTS',
                'elk.nodeSize.minimum': `(${measure.width},${measure.height})`,
                // Nodes of one layer line up at the side facing the previous layer.
                'elk.alignment': direction === 'DOWN' ? 'TOP' : 'LEFT',
                ...(compound ? {
                    'elk.padding': `[top=${measure.height + metrics.nestedPadding / 2},left=${metrics.nestedPadding},bottom=${metrics.nestedPadding},right=${metrics.nestedPadding}]`,
                } : {}),
            },
            width: measure.width,
            height: measure.height,
            ports: [
                ...node.ports.map(toElkPort),
                ...[...groupPorts].filter(([, port]) => port.nodeId === node.id).map(([group, port]): ElkPort => ({
                    id: groupPortId(group), width: 0, height: 0,
                    layoutOptions: { 'elk.port.side': port.side, 'elk.port.borderOffset': '0' },
                })),
            ],
            children: node.children.map(toElkNode),
        };
        return elk;
    }

    function toElkPort(port: GraphPort): ElkPort {
        const lines = measureLines(measurer, port.label);
        portLabels.set(port.id, lines);
        return {
            id: port.id,
            width: metrics.portSize,
            height: metrics.portSize,
            layoutOptions: {
                'elk.port.side': SIDES[port.side],
                'elk.port.borderOffset': String(-metrics.portSize / 2),
            },
            labels: lines.length ? [{ text: lines.map(l => l.line.segments.map(s => s.text).join('')).join('\n'), width: blockWidth(lines), height: blockHeight(lines) }] : [],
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
        const ports = node.ports.map(port => laidOutPort(port, elk?.ports?.find(p => p.id === port.id)));
        const measure = measures.get(node.id) ?? measureNode(node, measurer, metrics);
        return { node, box, measure, children: node.children.map(laidOutNode), ports };
    };
    const laidOutPort = (port: GraphPort, elk: ElkPort | undefined): LaidOutPort => {
        const origin = shift(elk ?? {});
        const box = { x: origin.x, y: origin.y, width: elk?.width ?? metrics.portSize, height: elk?.height ?? metrics.portSize };
        const lines = portLabels.get(port.id) ?? [];
        const elkLabel = elk?.labels?.[0];
        // Port label coordinates are relative to the port.
        const label = lines.length && elkLabel ? {
            box: { x: box.x + (elkLabel.x ?? 0), y: box.y + (elkLabel.y ?? 0), width: elkLabel.width ?? 0, height: elkLabel.height ?? 0 },
            lines,
        } : undefined;
        return { port, box, side: port.side, label, ports: [] };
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

