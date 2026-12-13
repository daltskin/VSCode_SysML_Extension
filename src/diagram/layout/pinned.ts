/**
 * Applies what was placed by hand (positions.ts) to an automatic layout:
 *
 * - A node with a position is put there, with everything inside it; a node
 *   with a size gets it, no smaller than its content.
 * - A node without one (new in the model) keeps its automatic place, or the
 *   nearest free place beside its neighbours, so the diagram does not jump.
 * - A node grows to hold children dragged beyond its edge; swimlanes stay
 *   side by side, edge to edge.
 * - A port with a placement goes to that side of its node, that far along.
 * - An edge whose segments were placed keeps them while it still meets its
 *   ends. Other edges whose ends moved are routed again (orthogonalRouter.ts),
 *   edges whose ends moved together are moved with them, and line jumps
 *   (8.2.3.1) are found again over all edges.
 * - A moved label keeps its offset from its anchor (editing.ts).
 */

import type { GraphEdge, PortSide } from '../views/graph';
import { attaches, edgeLabelAnchor, isOrthogonal, minimumSize, portBox } from './editing';
import { portLabelBox, type Box, type LaidOutDiagram, type LaidOutEdge, type LaidOutFrame, type LaidOutLabel, type LaidOutNode, type LaidOutPort, type Point } from './layout';
import { findLineJumps } from './lineJumps';
import type { MeasuredLine } from './measure';
import type { LayoutMetrics } from './metrics';
import { routeCrossings, routeOrthogonal, type RouteEnd } from './orthogonalRouter';
import { placeLabel } from './overlayRouter';
import { isEmptyPositions, labelKey, type ViewPositions } from './positions';

export interface PinOptions {
    readonly metrics: LayoutMetrics;
    readonly lineJumps?: boolean;
}

/** Mutable working copy of a laid-out node. */
interface MNode {
    readonly source: LaidOutNode;
    box: Box;
    label?: { box: Box; lines: readonly MeasuredLine[] };
    ports: MPort[];
    children: MNode[];
}

interface MPort {
    readonly source: LaidOutPort;
    box: Box;
    side: PortSide;
    labelBox?: Box;
    ports: MPort[];
}

export function applyPositions(layout: LaidOutDiagram, positions: ViewPositions | undefined, options: PinOptions): LaidOutDiagram {
    // A sequence view's lifelines and rows follow the model's order; it is not placed by hand.
    if (!positions || isEmptyPositions(positions) || layout.graph.layout === 'sequence') return layout;
    const pins = positions.nodes;
    const labelPins = positions.labels ?? {};
    const { metrics } = options;
    const gap = Math.max(8, Math.round(metrics.nodeSpacing / 2));
    const roots = layout.nodes.map(toMutable);
    /** Swimlanes and regions: their container sizes them. */
    const parentLanes = new Set<string>();
    const collectLanes = (node: MNode): void => {
        if (node.source.node.lanes || node.source.node.regions) node.children.forEach(child => parentLanes.add(child.source.node.id));
        node.children.forEach(collectLanes);
    };
    roots.forEach(collectLanes);
    const frame = layout.frame;
    const tabBottom = Math.max(frame.tab.box.y + frame.tab.box.height, frame.infoTopRight ? frame.infoTopRight.box.y + frame.infoTopRight.box.height : 0);
    // Top-level content stays below the name tab and inside the frame padding.
    placeSiblings(roots, frame.box, { x: frame.box.x + metrics.framePadding, y: tabBottom + metrics.framePadding / 2 }, undefined);
    roots.forEach(placePorts);
    roots.forEach(placeLabels);

    /** Ports placed by hand: on their side, that far along. A port with nested ports keeps its side and slides along it. */
    function placePorts(node: MNode): void {
        for (const port of node.ports) {
            const pin = positions?.ports?.[port.source.port.id];
            if (!pin) continue;
            if (port.ports.length) {
                if (pin.side !== port.side) continue;
                const verticalSide = port.side === 'left' || port.side === 'right';
                const length = verticalSide ? node.box.height : node.box.width;
                const size = verticalSide ? port.box.height : port.box.width;
                const centre = Math.min(Math.max(pin.offset, size / 2), length - size / 2);
                const now = verticalSide ? port.box.y + size / 2 - node.box.y : port.box.x + size / 2 - node.box.x;
                translatePort(port, verticalSide ? 0 : centre - now, verticalSide ? centre - now : 0);
                continue;
            }
            port.box = portBox(node.box, pin.side, pin.offset, port.box.width, port.box.height);
            if (port.labelBox) {
                const inside = !!port.source.port.labelInside;
                port.labelBox = portLabelBox(pin.side, inside, port.box, node.box, port.labelBox.width, port.labelBox.height);
            }
            port.side = pin.side;
        }
        node.children.forEach(placePorts);
    }

    /** Port and symbol names moved by hand: that far from their port or symbol. */
    function placeLabels(node: MNode): void {
        const nodePin = labelPins[labelKey.node(node.source.node.id)];
        if (nodePin && node.label) node.label = { ...node.label, box: { ...node.label.box, x: node.box.x + nodePin.dx, y: node.box.y + nodePin.dy } };
        const ports = (list: readonly MPort[]): void => list.forEach(port => {
            const pin = labelPins[labelKey.port(port.source.port.id)];
            if (pin && port.labelBox && !port.ports.length) port.labelBox = { ...port.labelBox, x: port.box.x + pin.dx, y: port.box.y + pin.dy };
            ports(port.ports);
        });
        ports(node.ports);
        node.children.forEach(placeLabels);
    }

    function placeSiblings(nodes: MNode[], origin: Point, min: Point, parent: MNode | undefined): void {
        // Children first: a node's size depends on where its children went.
        for (const node of nodes) {
            const pad = metrics.nestedPadding / 2;
            if (node.children.length) {
                const header = node.source.measure.headerHeight;
                placeSiblings(node.children, node.box, { x: node.box.x + pad, y: node.box.y + header + pad / 2 }, node);
                if (node.source.node.lanes) packLanes(node);
            }
            resize(node);
            if (node.children.length) grow(node, pad);
        }
        if (parent?.source.node.lanes) return; // packed by packLanes
        if (parent?.source.node.regions) {
            separate(nodes);
            return;
        }
        const placed: Box[] = [];
        const pinned = nodes.filter(node => pins[node.source.node.id]);
        const free = nodes.filter(node => !pins[node.source.node.id]);
        for (const node of [...pinned, ...free]) {
            const p = pins[node.source.node.id];
            // Positions are kept in whole pixels: less than a pixel off is where the layout put it.
            const same = p && Math.abs(origin.x + p.x - node.box.x) < 1 && Math.abs(origin.y + p.y - node.box.y) < 1;
            const wanted = p && !same ? { x: origin.x + p.x, y: origin.y + p.y } : { x: node.box.x, y: node.box.y };
            const at = freeSpot({ x: Math.max(min.x, wanted.x), y: Math.max(min.y, wanted.y) }, node.box, placed, gap, min);
            translate(node, at.x - node.box.x, at.y - node.box.y);
            placed.push(node.box);
        }
    }

    /** Swimlanes side by side, edge to edge, all as tall as the tallest. */
    function packLanes(container: MNode): void {
        const lanes = [...container.children].sort((a, b) => a.box.x - b.box.x);
        if (!lanes.length) return;
        let x = lanes[0].box.x;
        const height = Math.max(...lanes.map(lane => lane.box.height));
        for (const lane of lanes) {
            translate(lane, x - lane.box.x, 0);
            lane.box = { ...lane.box, height };
            x += lane.box.width;
        }
    }

    /** Regions of a parallel state keep apart when one has grown: later ones move along. */
    function separate(regions: MNode[]): void {
        const sorted = [...regions].sort((a, b) => a.box.x - b.box.x || a.box.y - b.box.y);
        const horizontal = sorted.length < 2 || Math.abs(sorted[1].box.x - sorted[0].box.x) >= Math.abs(sorted[1].box.y - sorted[0].box.y);
        if (!horizontal) sorted.sort((a, b) => a.box.y - b.box.y);
        for (let i = 1; i < sorted.length; i++) {
            const prev = sorted[i - 1].box;
            const box = sorted[i].box;
            const need = horizontal ? prev.x + prev.width + gap / 2 - box.x : prev.y + prev.height + gap / 2 - box.y;
            if (need > 0) translate(sorted[i], horizontal ? need : 0, horizontal ? 0 : need);
        }
    }

    /** A node resized by hand: its size, no smaller than its content; the ports on the right and bottom move with those sides. */
    function resize(node: MNode): void {
        const pin = pins[node.source.node.id];
        if (pin?.width === undefined || pin.height === undefined || parentLanes.has(node.source.node.id)) return;
        const min = minimumSize(node.source);
        const dw = Math.max(min.width, pin.width) - node.box.width;
        const dh = Math.max(min.height, pin.height) - node.box.height;
        if (!dw && !dh) return;
        node.box = { ...node.box, width: node.box.width + dw, height: node.box.height + dh };
        for (const port of node.ports) {
            if (port.side === 'right') translatePort(port, dw, 0);
            if (port.side === 'bottom') translatePort(port, 0, dh);
        }
    }

    /** Grows a node to hold its children, moving the ports on the sides that move. */
    function grow(node: MNode, pad: number): void {
        const right = Math.max(...node.children.map(c => c.box.x + c.box.width)) + (node.source.node.lanes ? 0 : pad);
        const bottom = Math.max(...node.children.map(c => c.box.y + c.box.height)) + (node.source.node.lanes ? 0 : pad);
        const dw = Math.max(0, right - (node.box.x + node.box.width));
        const dh = Math.max(0, bottom - (node.box.y + node.box.height));
        if (!dw && !dh) return;
        node.box = { ...node.box, width: node.box.width + dw, height: node.box.height + dh };
        for (const port of node.ports) {
            if (port.side === 'right') translatePort(port, dw, 0);
            if (port.side === 'bottom') translatePort(port, 0, dh);
        }
    }

    /**
     * The free place nearest to `wanted` for a box: there if it overlaps
     * nothing placed, else right of or below a placed box.
     */
    function freeSpot(wanted: Point, box: Box, placed: readonly Box[], spacing: number, min: Point): Point {
        const fits = (p: Point): boolean => p.x >= min.x - 0.5 && p.y >= min.y - 0.5
            && !placed.some(b => p.x < b.x + b.width + spacing && b.x < p.x + box.width + spacing
                && p.y < b.y + b.height + spacing && b.y < p.y + box.height + spacing);
        if (fits(wanted)) return wanted;
        const candidates: Point[] = [];
        for (const b of placed) {
            candidates.push({ x: b.x + b.width + spacing, y: wanted.y }, { x: wanted.x, y: b.y + b.height + spacing });
            candidates.push({ x: b.x + b.width + spacing, y: b.y }, { x: b.x, y: b.y + b.height + spacing });
            candidates.push({ x: b.x - box.width - spacing, y: wanted.y }, { x: wanted.x, y: b.y - box.height - spacing });
        }
        const distance = (p: Point): number => Math.abs(p.x - wanted.x) + Math.abs(p.y - wanted.y);
        candidates.sort((a, b) => distance(a) - distance(b) || a.y - b.y || a.x - b.x);
        const found = candidates.find(fits);
        if (found) return found;
        // Below everything placed.
        return { x: Math.max(min.x, wanted.x), y: Math.max(...placed.map(b => b.y + b.height)) + spacing };
    }

    // ------------------------------------------------------------ edges

    const before = new Map<string, Box>();
    const after = new Map<string, Box>();
    const ownerOfPort = new Map<string, string>();
    const parentOf = new Map<string, string>();
    const portSide = new Map<string, PortSide>();
    const collectBefore = (node: LaidOutNode): void => {
        before.set(node.node.id, node.box);
        const ports = (list: readonly LaidOutPort[]): void => list.forEach(port => {
            before.set(port.port.id, port.box);
            ports(port.ports);
        });
        ports(node.ports);
        node.children.forEach(collectBefore);
    };
    layout.nodes.forEach(collectBefore);
    const collectAfter = (node: MNode, parent?: MNode): void => {
        after.set(node.source.node.id, node.box);
        if (parent) parentOf.set(node.source.node.id, parent.source.node.id);
        const ports = (list: readonly MPort[]): void => list.forEach(port => {
            after.set(port.source.port.id, port.box);
            ownerOfPort.set(port.source.port.id, node.source.node.id);
            portSide.set(port.source.port.id, port.side);
            ports(port.ports);
        });
        ports(node.ports);
        node.children.forEach(child => collectAfter(child, node));
    };
    roots.forEach(node => collectAfter(node));

    const nodeIds = [...after.keys()].filter(id => !ownerOfPort.has(id));
    /** Box of a node or port after placement (every end of an edge drawn has one). */
    const boxOf = (id: string): Box => after.get(id) ?? { x: 0, y: 0, width: 0, height: 0 };
    /** The node an end belongs to and the nodes holding it. */
    const ancestors = (id: string): Set<string> => {
        const result = new Set<string>();
        for (let current: string | undefined = ownerOfPort.get(id) ?? id; current; current = parentOf.get(current)) result.add(current);
        return result;
    };
    const delta = (id: string): Point | undefined => {
        const a = before.get(id);
        const b = after.get(id);
        if (!a || !b || a.width !== b.width || a.height !== b.height) return undefined;
        return { x: b.x - a.x, y: b.y - a.y };
    };
    const obstaclesFor = (edge: GraphEdge): Box[] => {
        const ends = new Set([...ancestors(edge.source), ...ancestors(edge.target)]);
        const result: Box[] = [];
        for (const id of nodeIds) if (!ends.has(id)) result.push(boxOf(id));
        // The end nodes (or the owners of end ports) themselves, unless one holds the other.
        const sourceNode = ownerOfPort.get(edge.source) ?? edge.source;
        const targetNode = ownerOfPort.get(edge.target) ?? edge.target;
        if (sourceNode !== targetNode) {
            if (!ancestors(edge.target).has(sourceNode)) result.push(boxOf(sourceNode));
            if (!ancestors(edge.source).has(targetNode)) result.push(boxOf(targetNode));
        }
        return result;
    };
    const endOf = (id: string, other: string, fixed?: RouteEnd['fixed']): RouteEnd => {
        const box = boxOf(id);
        const owner = ownerOfPort.get(id);
        if (fixed) return { box, fixed };
        if (!owner) return { box };
        // Towards a part nested in the port's owner, the edge leaves the port inwards.
        const otherNode = ownerOfPort.get(other) ?? other;
        return { box, port: { side: portSide.get(id) ?? 'left', inward: otherNode !== owner && ancestors(other).has(owner) } };
    };

    const routes: LaidOutEdge[] = [];
    const groupEnds = new Map<string, { point: Point; side: PortSide }>();
    const placedLabels: Box[] = [];
    const allNodeBoxes = nodeIds.map(boxOf);
    for (const edge of layout.edges) {
        const s = edge.edge.source;
        const t = edge.edge.target;
        if (!after.has(s) || !after.has(t)) {
            routes.push(edge);
            continue;
        }
        // Segments placed by hand, while the route still meets its ends.
        const placed = positions.edges?.[edge.edge.id];
        if (placed && !edge.edge.targetGroup) {
            const points = placed.map(p => ({ x: frame.box.x + p.x, y: frame.box.y + p.y }));
            const end = (id: string): { box: Box; port: boolean } => ({ box: boxOf(id), port: ownerOfPort.has(id) });
            if (isOrthogonal(points) && attaches(points, end(s), end(t))) {
                const labels = edge.labels.map((label): LaidOutLabel => {
                    const blockers = [...allNodeBoxes, ...placedLabels];
                    const box = label.label.placement === 'center'
                        ? placeLabel(points, label.box.width, label.box.height, blockers).box
                        : endLabel(points, label.label.placement === 'source', label.box.width, label.box.height, blockers);
                    placedLabels.push(box);
                    return { ...label, box };
                });
                routes.push({ edge: edge.edge, points, labels, jumps: [], pinned: true });
                continue;
            }
        }
        const ds = delta(s);
        const dt = delta(t);
        const obstacles = obstaclesFor(edge.edge);
        // Unmoved, or moved together: keep the route, moved along, if it still passes clear of nodes.
        if (ds && dt && ds.x === dt.x && ds.y === dt.y) {
            const moved = moveEdge(edge, ds);
            if (routeCrossings(moved.points, obstacles) === 0) {
                routes.push(moved);
                placedLabels.push(...moved.labels.map(l => l.box));
                if (edge.edge.targetGroup && moved.points.length >= 2) {
                    groupEnds.set(edge.edge.targetGroup, { point: moved.points[moved.points.length - 1], side: sideOf(moved.points, boxOf(t)) });
                }
                continue;
            }
        }
        const fixed = edge.edge.targetGroup ? groupEnds.get(edge.edge.targetGroup) : undefined;
        const route = routeOrthogonal(endOf(s, t), endOf(t, s, fixed), obstacles, routes.map(r => r.points), { margin: metrics.edgeNodeSpacing });
        if (edge.edge.targetGroup && !fixed) groupEnds.set(edge.edge.targetGroup, { point: route.points[route.points.length - 1], side: route.targetSide });
        const labels = edge.labels.map((label): LaidOutLabel => {
            const blockers = [...allNodeBoxes, ...placedLabels];
            const box = label.label.placement === 'center'
                ? placeLabel(route.points, label.box.width, label.box.height, blockers).box
                : endLabel(route.points, label.label.placement === 'source', label.box.width, label.box.height, blockers);
            placedLabels.push(box);
            return { ...label, box };
        });
        routes.push({ edge: edge.edge, points: route.points, labels, jumps: [] });
    }

    // Edge labels moved by hand keep their offset from the middle of their edge, or from the end they name.
    const labelled = routes.map((route): LaidOutEdge => {
        if (!route.labels.some((_, i) => labelPins[labelKey.edge(route.edge.id, i)])) return route;
        return {
            ...route,
            labels: route.labels.map((label, i) => {
                const pin = labelPins[labelKey.edge(route.edge.id, i)];
                if (!pin) return label;
                const anchor = edgeLabelAnchor(route.points, label.label.placement);
                return { ...label, box: { ...label.box, x: Math.round(anchor.x + pin.dx), y: Math.round(anchor.y + pin.dy) } };
            }),
        };
    });
    routes.splice(0, routes.length, ...labelled);

    const withJumps = options.lineJumps === false || metrics.lineJumpRadius <= 0
        ? routes.map(e => ({ ...e, jumps: [] }))
        : (() => {
            const jumps = findLineJumps(routes.map(e => e.points), metrics.lineJumpRadius);
            return routes.map((e, i) => ({ ...e, jumps: jumps[i] }));
        })();

    // ------------------------------------------------------------ frame

    let maxX = frame.box.x;
    let maxY = tabBottom;
    const extend = (b: Box): void => {
        maxX = Math.max(maxX, b.x + b.width);
        maxY = Math.max(maxY, b.y + b.height);
    };
    roots.forEach(node => {
        extend(node.box);
        if (node.label) extend(node.label.box);
        const ports = (list: readonly MPort[]): void => list.forEach(p => { extend(p.box); if (p.labelBox) extend(p.labelBox); ports(p.ports); });
        ports(node.ports);
    });
    for (const e of withJumps) {
        for (const p of e.points) extend({ x: p.x, y: p.y, width: 0, height: 0 });
        for (const l of e.labels) extend(l.box);
    }
    const infoBottom = frame.infoBottomRight;
    // As wide as the content, the name tab with the top-right info, and the bottom-right info (as layoutDiagram).
    const width = Math.ceil(Math.max(
        maxX + metrics.framePadding - frame.box.x,
        frame.tab.box.width + (frame.infoTopRight ? frame.infoTopRight.box.width + metrics.framePadding : 0),
        infoBottom ? infoBottom.box.width + metrics.framePadding : 0,
    ));
    const height = Math.ceil(maxY + metrics.framePadding + (infoBottom ? infoBottom.box.height : 0) - frame.box.y);
    const box = { ...frame.box, width, height };
    const newFrame: LaidOutFrame = {
        box,
        tab: frame.tab,
        infoTopRight: frame.infoTopRight && { ...frame.infoTopRight, box: { ...frame.infoTopRight.box, x: box.x + width - frame.infoTopRight.box.width } },
        infoBottomRight: infoBottom && {
            ...infoBottom,
            box: { ...infoBottom.box, x: box.x + width - infoBottom.box.width, y: box.y + height - infoBottom.box.height },
        },
    };
    const margin = frame.box.x;
    return {
        graph: layout.graph,
        frame: newFrame,
        nodes: roots.map(toLaidOut),
        edges: withJumps,
        width: width + 2 * margin,
        height: height + 2 * margin,
    };
}

function toMutable(node: LaidOutNode): MNode {
    return {
        source: node,
        box: node.box,
        ...(node.label ? { label: { box: node.label.box, lines: node.label.lines } } : {}),
        ports: node.ports.map(toMutablePort),
        children: node.children.map(toMutable),
    } as MNode;
}

function toMutablePort(port: LaidOutPort): MPort {
    return { source: port, box: port.box, side: port.side, ...(port.label ? { labelBox: port.label.box } : {}), ports: port.ports.map(toMutablePort) };
}

function toLaidOut(node: MNode): LaidOutNode {
    return {
        ...node.source,
        box: node.box,
        ...(node.label ? { label: { lines: node.label.lines, box: node.label.box } } : {}),
        ports: node.ports.map(toLaidOutPort),
        children: node.children.map(toLaidOut),
    };
}

function toLaidOutPort(port: MPort): LaidOutPort {
    return {
        ...port.source,
        box: port.box,
        side: port.side,
        label: port.source.label && { ...port.source.label, box: port.labelBox ?? port.source.label.box },
        ports: port.ports.map(toLaidOutPort),
    };
}

const shiftBox = (b: Box, dx: number, dy: number): Box => ({ ...b, x: b.x + dx, y: b.y + dy });

function translate(node: MNode, dx: number, dy: number): void {
    if (!dx && !dy) return;
    node.box = shiftBox(node.box, dx, dy);
    if (node.label) node.label = { ...node.label, box: shiftBox(node.label.box, dx, dy) };
    node.ports.forEach(port => translatePort(port, dx, dy));
    node.children.forEach(child => translate(child, dx, dy));
}

function translatePort(port: MPort, dx: number, dy: number): void {
    port.box = shiftBox(port.box, dx, dy);
    if (port.labelBox) port.labelBox = shiftBox(port.labelBox, dx, dy);
    port.ports.forEach(child => translatePort(child, dx, dy));
}

function moveEdge(edge: LaidOutEdge, d: Point): LaidOutEdge {
    if (!d.x && !d.y) return edge;
    return {
        ...edge,
        points: edge.points.map(p => ({ x: p.x + d.x, y: p.y + d.y })),
        labels: edge.labels.map(l => ({ ...l, box: shiftBox(l.box, d.x, d.y) })),
    };
}

/** The side of `box` that a route's last point lies on. */
function sideOf(points: readonly Point[], box: Box): PortSide {
    const p = points[points.length - 1];
    const distances: [PortSide, number][] = [
        ['left', Math.abs(p.x - box.x)], ['right', Math.abs(p.x - box.x - box.width)],
        ['top', Math.abs(p.y - box.y)], ['bottom', Math.abs(p.y - box.y - box.height)],
    ];
    return distances.sort((a, b) => a[1] - b[1])[0][0];
}

/** A label at one end of a route (end names, multiplicities): beside the segment that meets the end. */
function endLabel(route: readonly Point[], atSource: boolean, width: number, height: number, blockers: readonly Box[]): Box {
    const [end, next] = atSource ? [route[0], route[1]] : [route[route.length - 1], route[route.length - 2]];
    if (!end || !next) return { x: 0, y: 0, width, height };
    const offset = 6;
    const horizontal = Math.abs(end.y - next.y) < 0.5;
    const along = horizontal ? Math.sign(next.x - end.x) : Math.sign(next.y - end.y);
    const places: Box[] = horizontal
        ? [
            { x: along > 0 ? end.x + offset : end.x - offset - width, y: end.y - height - 2, width, height },
            { x: along > 0 ? end.x + offset : end.x - offset - width, y: end.y + 2, width, height },
        ]
        : [
            { x: end.x + 4, y: along > 0 ? end.y + offset : end.y - offset - height, width, height },
            { x: end.x - 4 - width, y: along > 0 ? end.y + offset : end.y - offset - height, width, height },
        ];
    const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    return places.find(p => !blockers.some(b => overlaps(p, b))) ?? places[0];
}
