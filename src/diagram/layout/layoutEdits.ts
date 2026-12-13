/**
 * Edits made by hand in a diagram, turned into the positions saved for its
 * view (positions.ts). Each edit starts from the diagram as drawn: every
 * movable node's place is saved, so the rest stays where it is, and what
 * else was placed by hand is kept where it still applies. Routes placed by
 * hand follow their ends when nodes or ports move (editing.ts `followEnds`).
 */

import type { PortSide } from '../views/graph';
import { edgeLabelAnchor, followEnds, minimumSize } from './editing';
import type { Box, LaidOutDiagram, LaidOutEdge, LaidOutNode, LaidOutPort, Point } from './layout';
import {
    isMovable, labelKey, snapshotPositions, type LabelOffset, type NodePosition, type PortPlacement, type ViewPositions,
} from './positions';

export type LayoutEdit =
    /** Nodes moved by these offsets; their new corners snap to the grid. */
    | { readonly kind: 'move'; readonly moves: Readonly<Record<string, Point>>; readonly grid?: number }
    /** Nodes given these boxes (absolute), no smaller than their content. */
    | { readonly kind: 'resize'; readonly boxes: Readonly<Record<string, Box>> }
    /** A port placed on a side of its node, its centre that far along it. */
    | { readonly kind: 'port'; readonly portId: string; readonly side: PortSide; readonly offset: number }
    /** A label's top-left corner put here (absolute). */
    | { readonly kind: 'label'; readonly key: string; readonly at: Point }
    /** An edge given this route (absolute), from its source to its target. */
    | { readonly kind: 'route'; readonly edgeId: string; readonly points: readonly Point[] }
    /** An edge's route, or a label, back to automatic. */
    | { readonly kind: 'unpin'; readonly edgeId?: string; readonly labelKey?: string };

interface Indexed {
    readonly nodes: Map<string, { node: LaidOutNode; parent?: LaidOutNode }>;
    readonly ports: Map<string, { port: LaidOutPort; owner: LaidOutNode }>;
    readonly edges: Map<string, LaidOutEdge>;
}

function indexLayout(layout: LaidOutDiagram): Indexed {
    const nodes = new Map<string, { node: LaidOutNode; parent?: LaidOutNode }>();
    const ports = new Map<string, { port: LaidOutPort; owner: LaidOutNode }>();
    const visit = (node: LaidOutNode, parent?: LaidOutNode): void => {
        nodes.set(node.node.id, { node, parent });
        const walk = (list: readonly LaidOutPort[]): void => list.forEach(port => { ports.set(port.port.id, { port, owner: node }); walk(port.ports); });
        walk(node.ports);
        node.children.forEach(child => visit(child, node));
    };
    layout.nodes.forEach(node => visit(node));
    return { nodes, ports, edges: new Map(layout.edges.map(edge => [edge.edge.id, edge])) };
}

/** The positions to save after an edit of a diagram drawn with `previous`. */
export function applyEdit(layout: LaidOutDiagram, previous: ViewPositions | undefined, edit: LayoutEdit): ViewPositions {
    const index = indexLayout(layout);
    const origin = layout.frame.box;
    /** How far each node and port moves (absolute), to keep routes placed by hand on their ends. */
    const moved = new Map<string, Point>();
    /** Ends that moved in a way a route cannot follow (a port to another side). */
    const detached = new Set<string>();
    const shiftAll = (node: LaidOutNode, d: Point): void => {
        moved.set(node.node.id, d);
        const walk = (list: readonly LaidOutPort[]): void => list.forEach(port => { moved.set(port.port.id, d); walk(port.ports); });
        walk(node.ports);
        node.children.forEach(child => shiftAll(child, d));
    };

    let moves: Record<string, Point> = {};
    let grid = 0;
    const sizes: Record<string, { width: number; height: number }> = {};
    /** Children kept where they are while their parent's corner moves (resized from the left or top). */
    const counterMoves: Record<string, Point> = {};
    const resized = new Map<string, { before: Box; after: Box }>();
    if (edit.kind === 'move') {
        moves = { ...edit.moves };
        grid = edit.grid ?? 0;
        for (const [id, d] of Object.entries(edit.moves)) {
            const entry = index.nodes.get(id);
            if (entry) shiftAll(entry.node, d);
        }
    }
    if (edit.kind === 'resize') {
        for (const [id, wanted] of Object.entries(edit.boxes)) {
            const entry = index.nodes.get(id);
            if (!entry) continue;
            const { node } = entry;
            const min = minimumSize(node);
            const after = { x: Math.round(wanted.x), y: Math.round(wanted.y), width: Math.max(min.width, Math.round(wanted.width)), height: Math.max(min.height, Math.round(wanted.height)) };
            const corner = { x: after.x - node.box.x, y: after.y - node.box.y };
            if (corner.x || corner.y) moves[id] = corner;
            sizes[id] = { width: after.width, height: after.height };
            resized.set(id, { before: node.box, after });
            for (const child of node.children) counterMoves[child.node.id] = { x: -corner.x, y: -corner.y };
            moved.set(id, { x: 0, y: 0 });
            for (const port of node.ports) {
                const d = portShift(port.side, node.box, after);
                const walk = (p: LaidOutPort): void => { moved.set(p.port.id, d); p.ports.forEach(walk); };
                walk(port);
            }
        }
    }

    const snapshot = snapshotPositions(layout, { ...moves, ...counterMoves }, grid, previous);
    const nodes: Record<string, NodePosition> = { ...snapshot.nodes };
    for (const [id, size] of Object.entries(sizes)) if (nodes[id]) nodes[id] = { ...nodes[id], ...size };

    // What else was placed by hand, where it still applies.
    const ports: Record<string, PortPlacement> = {};
    for (const [id, p] of Object.entries(previous?.ports ?? {})) if (index.ports.has(id)) ports[id] = p;
    const labels: Record<string, LabelOffset> = {};
    for (const [key, l] of Object.entries(previous?.labels ?? {})) if (labelExists(index, key)) labels[key] = l;

    if (edit.kind === 'port') {
        const entry = index.ports.get(edit.portId);
        if (entry) {
            const { port, owner } = entry;
            if (edit.side !== port.side) {
                detached.add(edit.portId);
                delete labels[labelKey.port(edit.portId)];
            } else {
                const verticalSide = edit.side === 'left' || edit.side === 'right';
                const now = verticalSide ? port.box.y + port.box.height / 2 - owner.box.y : port.box.x + port.box.width / 2 - owner.box.x;
                const d = verticalSide ? { x: 0, y: edit.offset - now } : { x: edit.offset - now, y: 0 };
                const walk = (p: LaidOutPort): void => { moved.set(p.port.id, d); p.ports.forEach(walk); };
                walk(port);
            }
            ports[edit.portId] = { side: edit.side, offset: Math.round(edit.offset) };
        }
    }

    // Routes placed by hand that were drawn as placed: they follow their ends.
    const edges: Record<string, Point[]> = {};
    for (const [id] of Object.entries(previous?.edges ?? {})) {
        const laid = index.edges.get(id);
        if (!laid?.pinned) continue;
        const { source, target } = laid.edge;
        if (detached.has(source) || detached.has(target)) continue;
        const ds = endShift(laid.points[0], source, moved, resized, index);
        const dt = endShift(laid.points[laid.points.length - 1], target, moved, resized, index);
        const followed = followEnds(laid.points, ds, dt);
        if (followed) edges[id] = followed.map(p => ({ x: Math.round(p.x - origin.x), y: Math.round(p.y - origin.y) }));
    }

    if (edit.kind === 'route') {
        if (index.edges.has(edit.edgeId)) edges[edit.edgeId] = edit.points.map(p => ({ x: Math.round(p.x - origin.x), y: Math.round(p.y - origin.y) }));
    }
    if (edit.kind === 'label') {
        const anchor = labelAnchor(index, edit.key);
        if (anchor) labels[edit.key] = { dx: Math.round(edit.at.x - anchor.x), dy: Math.round(edit.at.y - anchor.y) };
    }
    if (edit.kind === 'unpin') {
        if (edit.edgeId) delete edges[edit.edgeId];
        if (edit.labelKey) delete labels[edit.labelKey];
    }

    return {
        nodes,
        ...(Object.keys(ports).length ? { ports } : {}),
        ...(Object.keys(labels).length ? { labels } : {}),
        ...(Object.keys(edges).length ? { edges } : {}),
        ...(previous?.hidden?.length ? { hidden: previous.hidden } : {}),
    };
}

/** How a port moves when its node is resized from `before` to `after`: with the side it is on. */
function portShift(side: PortSide, before: Box, after: Box): Point {
    const left = after.x - before.x;
    const top = after.y - before.y;
    const right = after.x + after.width - before.x - before.width;
    const bottom = after.y + after.height - before.y - before.height;
    switch (side) {
        case 'right': return { x: right, y: top };
        case 'bottom': return { x: left, y: bottom };
        default: return { x: left, y: top };
    }
}

/**
 * How the end of a route moves: with its port or node; on a resized node's
 * border, with the side it lies on.
 */
function endShift(point: Point, id: string, moved: Map<string, Point>, resized: Map<string, { before: Box; after: Box }>, index: Indexed): Point {
    const resize = resized.get(id);
    if (resize && !index.ports.has(id)) {
        const { before: b, after: a } = resize;
        const t = 1.5;
        if (Math.abs(point.x - b.x) <= t) return { x: a.x - b.x, y: clamp(point.y, a.y, a.y + a.height) - point.y };
        if (Math.abs(point.x - b.x - b.width) <= t) return { x: a.x + a.width - b.x - b.width, y: clamp(point.y, a.y, a.y + a.height) - point.y };
        if (Math.abs(point.y - b.y) <= t) return { x: clamp(point.x, a.x, a.x + a.width) - point.x, y: a.y - b.y };
        return { x: clamp(point.x, a.x, a.x + a.width) - point.x, y: a.y + a.height - b.y - b.height };
    }
    return moved.get(id) ?? { x: 0, y: 0 };
}

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

function labelExists(index: Indexed, key: string): boolean {
    return !!labelAnchor(index, key);
}

/** The point a label key is kept relative to (positions.ts `labels`). */
function labelAnchor(index: Indexed, key: string): Point | undefined {
    const edge = /^edge:(.*):(\d+)$/.exec(key);
    if (edge) {
        const laid = index.edges.get(edge[1]);
        const label = laid?.labels[Number(edge[2])];
        return laid && label ? edgeLabelAnchor(laid.points, label.label.placement) : undefined;
    }
    if (key.startsWith('port:')) {
        const entry = index.ports.get(key.slice('port:'.length));
        return entry?.port.label && !entry.port.ports.length ? { x: entry.port.box.x, y: entry.port.box.y } : undefined;
    }
    if (key.startsWith('node:')) {
        const entry = index.nodes.get(key.slice('node:'.length));
        return entry?.node.label ? { x: entry.node.box.x, y: entry.node.box.y } : undefined;
    }
    return undefined;
}

/** Nodes of a laid-out diagram that can be dragged, by id. */
export function movableNodeIds(layout: LaidOutDiagram): Set<string> {
    const ids = new Set<string>();
    const visit = (node: LaidOutNode, parent?: LaidOutNode): void => {
        if (isMovable(node, parent)) ids.add(node.node.id);
        node.children.forEach(child => visit(child, node));
    };
    layout.nodes.forEach(node => visit(node));
    return ids;
}
