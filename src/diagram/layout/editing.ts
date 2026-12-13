/**
 * Geometry of editing a diagram by hand (positions.ts), shared by the layout
 * that applies what was placed (pinned.ts) and the webview where it is
 * placed: label anchors, port placement on a node's border, resizing within
 * a node's content, dragging a segment of an orthogonal route, keeping a
 * route attached when its ends move, aligning and distributing nodes.
 */

import type { EdgeLabel, PortSide } from '../views/graph';
import type { Box, LaidOutNode, Point } from './layout';
import { symbolSize } from './measure';

// ------------------------------------------------------------ labels

/** The point of a route at half its length. */
export function routeMidpoint(points: readonly Point[]): Point {
    if (!points.length) return { x: 0, y: 0 };
    let total = 0;
    for (let i = 1; i < points.length; i++) total += Math.abs(points[i].x - points[i - 1].x) + Math.abs(points[i].y - points[i - 1].y);
    let left = total / 2;
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        const length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
        if (left <= length && length > 0) {
            const t = left / length;
            return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        }
        left -= length;
    }
    return points[points.length - 1];
}

/** What a moved edge label is kept relative to: the middle of its edge, or the end it names. */
export function edgeLabelAnchor(points: readonly Point[], placement: EdgeLabel['placement']): Point {
    if (placement === 'source') return points[0] ?? { x: 0, y: 0 };
    if (placement === 'target') return points[points.length - 1] ?? { x: 0, y: 0 };
    return routeMidpoint(points);
}

// ------------------------------------------------------------ nodes

/** The smallest a node may be resized to: its content (name and compartments). */
export function minimumSize(node: LaidOutNode): { width: number; height: number } {
    return { width: Math.ceil(node.measure.width), height: Math.ceil(node.measure.height + (node.measure.footerHeight ?? 0)) };
}

/** Nodes that can be resized: boxes, not symbols (start, fork, decision), swimlanes, regions or what holds lanes. */
export function isResizable(node: LaidOutNode, parent?: LaidOutNode): boolean {
    if (parent?.node.lanes || parent?.node.regions || node.node.lanes || node.node.production === 'lifeline') return false;
    return !symbolSize(node.node);
}

/** A resize handle: the sides of the box it moves. */
export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/**
 * The box after dragging `handle` by (dx, dy), no smaller than `min`, with
 * the moved sides on the grid (0: whole pixels).
 */
export function resizeBox(box: Box, handle: Handle, dx: number, dy: number, min: { width: number; height: number }, grid = 0): Box {
    const snap = (value: number): number => grid > 0 ? Math.round(value / grid) * grid : Math.round(value);
    let { x, y, width, height } = box;
    const right = box.x + box.width;
    const bottom = box.y + box.height;
    if (handle.includes('e')) width = Math.max(min.width, snap(right + dx) - x);
    if (handle.includes('s')) height = Math.max(min.height, snap(bottom + dy) - y);
    if (handle.includes('w')) {
        x = Math.min(snap(box.x + dx), right - min.width);
        width = right - x;
    }
    if (handle.includes('n')) {
        y = Math.min(snap(box.y + dy), bottom - min.height);
        height = bottom - y;
    }
    return { x, y, width, height };
}

// ------------------------------------------------------------ ports

/** The length of a side of a box. */
const sideLength = (box: Box, side: PortSide): number => side === 'left' || side === 'right' ? box.height : box.width;

/** A port's square straddling `side` of its node, its centre `offset` from the side's top or left end. */
export function portBox(owner: Box, side: PortSide, offset: number, width: number, height: number): Box {
    const along = Math.min(Math.max(offset, Math.min(width, height) / 2), sideLength(owner, side) - Math.min(width, height) / 2);
    switch (side) {
        case 'left': return { x: owner.x - width / 2, y: owner.y + along - height / 2, width, height };
        case 'right': return { x: owner.x + owner.width - width / 2, y: owner.y + along - height / 2, width, height };
        case 'top': return { x: owner.x + along - width / 2, y: owner.y - height / 2, width, height };
        default: return { x: owner.x + along - width / 2, y: owner.y + owner.height - height / 2, width, height };
    }
}

/** Where a port's centre lies on its node's border: the side and the distance from its start. */
export function portPlacementOf(owner: Box, port: Box, side: PortSide): { side: PortSide; offset: number } {
    const cx = port.x + port.width / 2;
    const cy = port.y + port.height / 2;
    return { side, offset: Math.round(side === 'left' || side === 'right' ? cy - owner.y : cx - owner.x) };
}

/**
 * The place on a node's border nearest to a point, for a port dragged there:
 * the nearest side (only `sides`, if given) and the distance along it,
 * snapped to the grid and kept clear of the corners.
 */
export function portPlacementAt(owner: Box, point: Point, portSize: number, grid = 0, sides?: readonly PortSide[]): { side: PortSide; offset: number } {
    const distances: [PortSide, number][] = ([
        ['left', Math.abs(point.x - owner.x)], ['right', Math.abs(point.x - owner.x - owner.width)],
        ['top', Math.abs(point.y - owner.y)], ['bottom', Math.abs(point.y - owner.y - owner.height)],
    ] as [PortSide, number][]).filter(([side]) => !sides || sides.includes(side));
    const side = distances.sort((a, b) => a[1] - b[1])[0][0];
    const raw = side === 'left' || side === 'right' ? point.y - owner.y : point.x - owner.x;
    const snapped = grid > 0 ? Math.round((raw + (side === 'left' || side === 'right' ? owner.y : owner.x)) / grid) * grid - (side === 'left' || side === 'right' ? owner.y : owner.x) : Math.round(raw);
    const offset = Math.min(Math.max(snapped, portSize / 2), sideLength(owner, side) - portSize / 2);
    return { side, offset: Math.round(offset) };
}

// ------------------------------------------------------------ routes

const horizontal = (a: Point, b: Point): boolean => Math.abs(a.y - b.y) < 0.5;
const vertical = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < 0.5;

/** Every segment horizontal or vertical. */
export function isOrthogonal(points: readonly Point[]): boolean {
    for (let i = 1; i < points.length; i++) if (!horizontal(points[i - 1], points[i]) && !vertical(points[i - 1], points[i])) return false;
    return points.length >= 2;
}

/** A route without zero-length segments and without points in the middle of a straight run. */
export function simplifyRoute(points: readonly Point[]): Point[] {
    const out: Point[] = [];
    for (const p of points) {
        const q = { x: Math.round(p.x * 2) / 2, y: Math.round(p.y * 2) / 2 };
        const last = out[out.length - 1];
        if (last && Math.abs(last.x - q.x) < 0.5 && Math.abs(last.y - q.y) < 0.5) continue;
        out.push(q);
    }
    for (let i = out.length - 2; i >= 1; i--) {
        const [a, b, c] = [out[i - 1], out[i], out[i + 1]];
        if ((horizontal(a, b) && horizontal(b, c)) || (vertical(a, b) && vertical(b, c))) out.splice(i, 1);
    }
    return out;
}

/** Room left at an end before a dragged end segment turns away. */
const STUB = 16;

/**
 * The route after dragging segment `index` (from point `index` to the next)
 * across itself by `offset` (pixels; along y for a horizontal segment, along
 * x for a vertical one). An inner segment moves with its two ends; a segment
 * at an end keeps the end where it is and turns a short way out of it, so
 * the edge stays on its port or node.
 */
export function dragSegment(points: readonly Point[], index: number, offset: number): Point[] {
    if (index < 0 || index >= points.length - 1 || !offset) return [...points];
    const a = points[index];
    const b = points[index + 1];
    const isHorizontal = horizontal(a, b);
    const shift = (p: Point): Point => isHorizontal ? { x: p.x, y: p.y + offset } : { x: p.x + offset, y: p.y };
    const stub = (from: Point, to: Point): Point => {
        const length = Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
        const t = Math.min(STUB, length / 3) / (length || 1);
        return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    };
    const result = [...points];
    const last = points.length - 2;
    if (index === 0 && index === last) {
        const s = stub(a, b);
        const e = stub(b, a);
        return simplifyRoute([a, s, shift(s), shift(e), e, b]);
    }
    if (index === 0) {
        const s = stub(a, b);
        result.splice(0, 2, a, s, shift(s), shift(b));
        return simplifyRoute(result);
    }
    if (index === last) {
        const e = stub(b, a);
        result.splice(index, 2, shift(a), shift(e), e, b);
        return simplifyRoute(result);
    }
    result[index] = shift(a);
    result[index + 1] = shift(b);
    return simplifyRoute(result);
}

/**
 * A route kept attached to its ends when they move: moved along when both
 * ends moved alike, else its first and last segments follow their end (an
 * end segment keeps its direction, the next bend slides with it).
 * Undefined when the route cannot follow (a straight line between ends that
 * moved apart).
 */
export function followEnds(points: readonly Point[], source: Point, target: Point): Point[] | undefined {
    if (points.length < 2) return undefined;
    if (!source.x && !source.y && !target.x && !target.y) return [...points];
    if (source.x === target.x && source.y === target.y) return points.map(p => ({ x: p.x + source.x, y: p.y + source.y }));
    if (points.length === 2) return undefined;
    const out = points.map(p => ({ ...p }));
    const end = (i: number, next: number, d: Point): void => {
        if (!d.x && !d.y) return;
        const wasHorizontal = horizontal(points[i], points[next]);
        out[i] = { x: out[i].x + d.x, y: out[i].y + d.y };
        if (wasHorizontal) out[next] = { ...out[next], y: out[next].y + d.y };
        else out[next] = { ...out[next], x: out[next].x + d.x };
    };
    // With three points the bend belongs to both end segments: each keeps its own axis.
    if (points.length === 3) {
        const first = horizontal(points[0], points[1]);
        out[0] = { x: out[0].x + source.x, y: out[0].y + source.y };
        out[2] = { x: out[2].x + target.x, y: out[2].y + target.y };
        out[1] = first ? { x: out[2].x, y: out[0].y } : { x: out[0].x, y: out[2].y };
        return isOrthogonal(out) ? simplifyRoute(out) : undefined;
    }
    end(0, 1, source);
    end(out.length - 1, out.length - 2, target);
    return isOrthogonal(out) ? simplifyRoute(out) : undefined;
}

/** True when a route still starts on its source and ends on its target (a port's square, or a node's border). */
export function attaches(points: readonly Point[], source: { box: Box; port: boolean }, target: { box: Box; port: boolean }): boolean {
    if (points.length < 2) return false;
    const on = (p: Point, end: { box: Box; port: boolean }): boolean => {
        const b = end.box;
        const t = 1.5;
        const inX = p.x >= b.x - t && p.x <= b.x + b.width + t;
        const inY = p.y >= b.y - t && p.y <= b.y + b.height + t;
        if (end.port) return inX && inY;
        return inX && inY && (Math.abs(p.x - b.x) <= t || Math.abs(p.x - b.x - b.width) <= t || Math.abs(p.y - b.y) <= t || Math.abs(p.y - b.y - b.height) <= t);
    };
    return on(points[0], source) && on(points[points.length - 1], target);
}

// ------------------------------------------------------------ several nodes

export type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** How far each box moves to line up with the others: on the first box's left, centre, … */
export function alignBoxes(boxes: readonly Box[], how: Alignment): Point[] {
    if (!boxes.length) return [];
    const ref = boxes[0];
    return boxes.map(b => {
        switch (how) {
            case 'left': return { x: ref.x - b.x, y: 0 };
            case 'right': return { x: ref.x + ref.width - b.x - b.width, y: 0 };
            case 'center': return { x: Math.round(ref.x + ref.width / 2 - b.x - b.width / 2), y: 0 };
            case 'top': return { x: 0, y: ref.y - b.y };
            case 'bottom': return { x: 0, y: ref.y + ref.height - b.y - b.height };
            default: return { x: 0, y: Math.round(ref.y + ref.height / 2 - b.y - b.height / 2) };
        }
    });
}

/** How far each box moves for equal gaps between them, the outermost staying where they are. */
export function distributeBoxes(boxes: readonly Box[], axis: 'horizontal' | 'vertical'): Point[] {
    const moves: Point[] = boxes.map(() => ({ x: 0, y: 0 }));
    if (boxes.length < 3) return moves;
    const x = axis === 'horizontal';
    const order = boxes.map((b, i) => i).sort((i, j) => (x ? boxes[i].x - boxes[j].x : boxes[i].y - boxes[j].y));
    const start = (b: Box): number => (x ? b.x : b.y);
    const size = (b: Box): number => (x ? b.width : b.height);
    const first = boxes[order[0]];
    const last = boxes[order[order.length - 1]];
    const total = start(last) + size(last) - start(first);
    const gap = (total - order.reduce((sum, i) => sum + size(boxes[i]), 0)) / (order.length - 1);
    let at = start(first);
    for (const i of order) {
        const d = Math.round(at - start(boxes[i]));
        moves[i] = x ? { x: d, y: 0 } : { x: 0, y: d };
        at += size(boxes[i]) + gap;
    }
    return moves;
}
