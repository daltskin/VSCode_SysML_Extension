/**
 * Orthogonal edge routing around nodes placed by hand (8.2.3.1: lines of
 * straight segments). Used for the edges whose ends were moved from where the
 * layered layout put them.
 *
 * The route is a shortest path on a sparse grid made of the lines just
 * outside every node (plus the ends' own lines), costed by length, bends,
 * passing through nodes (heavily) and running along routes laid earlier, so
 * that parallel edges keep apart. Passing through a node is costly rather than
 * forbidden, so there is always a route.
 */

import type { PortSide } from '../core/graph';
import type { Box, Point } from './geometry';

/** Direction of travel: right, down, left, up. */
type Dir = 0 | 1 | 2 | 3;
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

export interface RouteEnd {
    /** The node, or the port square, the edge attaches to. */
    readonly box: Box;
    /**
     * A port: the side of its node it is on, and whether the edge leaves it
     * towards the inside of the node (to a part nested in the port's owner).
     * Without it, the edge may leave the box from the middle of any side.
     */
    readonly port?: { readonly side: PortSide; readonly inward: boolean };
    /** A fixed point and the direction the edge leaves it (shared ends of a group). */
    readonly fixed?: { readonly point: Point; readonly side: PortSide };
}

export interface RouterOptions {
    /** Distance kept from nodes. */
    readonly margin: number;
    /** Cost of a bend, in pixels of length. */
    readonly bendCost?: number;
    /** Cost per pixel inside a node the route should avoid. */
    readonly obstacleCost?: number;
    /** Cost per pixel running along an earlier route. */
    readonly overlapCost?: number;
}

export interface OrthogonalRoute {
    readonly points: Point[];
    /** Where and in which direction the route meets the target, to share it with other edges of a group. */
    readonly targetSide: PortSide;
}

const SIDE_DIR: Readonly<Record<PortSide, Dir>> = { right: 0, bottom: 1, left: 2, top: 3 };
const DIR_SIDE: readonly PortSide[] = ['right', 'bottom', 'left', 'top'];

interface Start { readonly point: Point; readonly stub: Point; readonly dir: Dir; readonly side: PortSide }

/**
 * Where an end may be left from: a point on its boundary, the point a margin
 * away, and the direction. A node may be left from the middle of each side,
 * and also opposite the other end where the two overlap, for a straight line.
 */
function startsOf(end: RouteEnd, margin: number, other: Box): Start[] {
    const stub = (point: Point, dir: Dir): Start => ({
        point, dir, side: DIR_SIDE[dir], stub: { x: point.x + DX[dir] * margin, y: point.y + DY[dir] * margin },
    });
    if (end.fixed) return [stub(end.fixed.point, SIDE_DIR[end.fixed.side])];
    const b = end.box;
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    const point: Record<PortSide, Point> = {
        right: { x: b.x + b.width, y: cy }, bottom: { x: cx, y: b.y + b.height }, left: { x: b.x, y: cy }, top: { x: cx, y: b.y },
    };
    if (end.port) {
        // A port square straddles the boundary: leave from its outer side, or its inner one going inwards.
        const outward = SIDE_DIR[end.port.side];
        const dir = (end.port.inward ? (outward + 2) % 4 : outward) as Dir;
        return [stub(point[DIR_SIDE[dir]], dir)];
    }
    const starts = ([0, 1, 2, 3] as Dir[]).map(dir => stub(point[DIR_SIDE[dir]], dir));
    const inset = Math.min(8, b.width / 4, b.height / 4);
    const lo = (a: number, c: number): number => Math.max(a, c);
    const hi = (a: number, c: number): number => Math.min(a, c);
    const x1 = lo(b.x + inset, other.x + inset);
    const x2 = hi(b.x + b.width - inset, other.x + other.width - inset);
    if (x2 - x1 > 2) {
        const x = (x1 + x2) / 2;
        if (Math.abs(x - cx) > 0.5) starts.push(stub({ x, y: b.y + b.height }, 1), stub({ x, y: b.y }, 3));
    }
    const y1 = lo(b.y + inset, other.y + inset);
    const y2 = hi(b.y + b.height - inset, other.y + other.height - inset);
    if (y2 - y1 > 2) {
        const y = (y1 + y2) / 2;
        if (Math.abs(y - cy) > 0.5) starts.push(stub({ x: b.x + b.width, y }, 0), stub({ x: b.x, y }, 2));
    }
    return starts;
}

/**
 * Routes from `source` to `target`, avoiding `obstacles` and keeping clear of
 * `existing` routes where it can.
 */
export function routeOrthogonal(
    source: RouteEnd, target: RouteEnd, obstacles: readonly Box[], existing: readonly (readonly Point[])[], options: RouterOptions,
): OrthogonalRoute {
    const margin = options.margin;
    const bendCost = options.bendCost ?? 2 * margin;
    const obstacleCost = options.obstacleCost ?? 60;
    const overlapCost = options.overlapCost ?? 3;
    const starts = startsOf(source, margin, target.box);
    const goals = startsOf(target, margin, source.box);

    // Grid lines: outside every obstacle, through every end and stub, and between close obstacles.
    const xs = new Set<number>();
    const ys = new Set<number>();
    for (const b of obstacles) {
        xs.add(b.x - margin); xs.add(b.x + b.width + margin);
        ys.add(b.y - margin); ys.add(b.y + b.height + margin);
    }
    for (const s of [...starts, ...goals]) {
        xs.add(s.point.x); xs.add(s.stub.x);
        ys.add(s.point.y); ys.add(s.stub.y);
    }
    for (const b of [source.box, target.box]) {
        xs.add(b.x - margin); xs.add(b.x + b.width + margin);
        ys.add(b.y - margin); ys.add(b.y + b.height + margin);
    }
    const gx = withMidlines([...xs].map(round).sort((a, b) => a - b));
    const gy = withMidlines([...ys].map(round).sort((a, b) => a - b));
    const ixMap = new Map(gx.map((v, i) => [v, i]));
    const iyMap = new Map(gy.map((v, i) => [v, i]));
    // Every end and stub coordinate is a grid line by construction.
    const ix = (x: number): number => ixMap.get(round(x)) ?? 0;
    const iy = (y: number): number => iyMap.get(round(y)) ?? 0;
    const W = gx.length;
    const H = gy.length;

    // Earlier routes as horizontal and vertical segments, for the overlap cost.
    const hSegs: { y: number; x1: number; x2: number }[] = [];
    const vSegs: { x: number; y1: number; y2: number }[] = [];
    for (const route of existing) {
        for (let i = 1; i < route.length; i++) {
            const a = route[i - 1];
            const b = route[i];
            if (Math.abs(a.y - b.y) < 0.5) hSegs.push({ y: a.y, x1: Math.min(a.x, b.x), x2: Math.max(a.x, b.x) });
            else if (Math.abs(a.x - b.x) < 0.5) vSegs.push({ x: a.x, y1: Math.min(a.y, b.y), y2: Math.max(a.y, b.y) });
        }
    }

    const stepCost = (x1: number, y1: number, x2: number, y2: number): number => {
        const length = Math.abs(x2 - x1) + Math.abs(y2 - y1);
        let cost = length;
        for (const b of obstacles) cost += obstacleCost * insideLength(x1, y1, x2, y2, b);
        const near = margin / 2;
        if (y1 === y2) {
            const lo = Math.min(x1, x2);
            const hi = Math.max(x1, x2);
            for (const s of hSegs) if (Math.abs(s.y - y1) < near) cost += overlapCost * Math.max(0, Math.min(hi, s.x2) - Math.max(lo, s.x1));
        } else {
            const lo = Math.min(y1, y2);
            const hi = Math.max(y1, y2);
            for (const s of vSegs) if (Math.abs(s.x - x1) < near) cost += overlapCost * Math.max(0, Math.min(hi, s.y2) - Math.max(lo, s.y1));
        }
        return cost;
    };

    // A* over (grid point, direction of arrival).
    const key = (i: number, j: number, d: Dir): number => (j * W + i) * 4 + d;
    const best = new Map<number, number>();
    const from = new Map<number, number>();
    const heap = new MinHeap();
    const goalAt = new Map<number, Start>();
    for (const g of goals) goalAt.set(iy(g.stub.y) * W + ix(g.stub.x), g);
    const h = (x: number, y: number): number => Math.min(...goals.map(g => Math.abs(g.stub.x - x) + Math.abs(g.stub.y - y)));
    const startOf = new Map<number, Start>();
    for (const s of starts) {
        const i = ix(s.stub.x);
        const j = iy(s.stub.y);
        const k = key(i, j, s.dir);
        const cost = stepCost(s.point.x, s.point.y, gx[i], gy[j]);
        if (cost < (best.get(k) ?? Infinity)) {
            best.set(k, cost);
            startOf.set(k, s);
            heap.push(k, cost + h(gx[i], gy[j]));
        }
    }
    let found: { k: number; goal: Start } | undefined;
    let foundCost = Infinity;
    for (let top = heap.pop(); top; top = heap.pop()) {
        const { key: k, priority } = top;
        const cost = best.get(k) ?? Infinity;
        if (priority - h(gx[(k >> 2) % W], gy[Math.floor((k >> 2) / W)]) > cost + 1e-6) continue; // stale
        const d = (k & 3) as Dir;
        const cell = k >> 2;
        const i = cell % W;
        const j = Math.floor(cell / W);
        const goal = goalAt.get(cell);
        if (goal) {
            // Arrive against the goal's outward direction: the last step runs into the end.
            const arrive = ((SIDE_DIR[goal.side] + 2) % 4) as Dir;
            const turn = d === arrive ? 0 : d === ((arrive + 2) % 4) ? 2 : 1;
            const total = cost + turn * bendCost;
            if (total < foundCost) {
                foundCost = total;
                found = { k, goal };
            }
            if (turn === 0) break;
        }
        if (found && priority >= foundCost) break;
        for (const nd of [0, 1, 2, 3] as Dir[]) {
            if (nd === ((d + 2) % 4)) continue; // no reversing
            const ni = i + DX[nd];
            const nj = j + DY[nd];
            if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
            const nk = key(ni, nj, nd);
            const ncost = cost + stepCost(gx[i], gy[j], gx[ni], gy[nj]) + (nd === d ? 0 : bendCost);
            if (ncost < (best.get(nk) ?? Infinity) - 1e-9) {
                best.set(nk, ncost);
                from.set(nk, k);
                heap.push(nk, ncost + h(gx[ni], gy[nj]));
            }
        }
    }
    if (!found) {
        // Unreachable on the grid (cannot happen with soft obstacles); join the ends with an elbow.
        const s = starts[0];
        const g = goals[0];
        return { points: simplify([s.point, s.stub, { x: g.stub.x, y: s.stub.y }, g.stub, g.point]), targetSide: g.side };
    }
    const cells: Point[] = [];
    let k: number | undefined = found.k;
    let first = found.k;
    while (k !== undefined) {
        const cell = k >> 2;
        cells.push({ x: gx[cell % W], y: gy[Math.floor(cell / W)] });
        first = k;
        k = from.get(k);
    }
    cells.reverse();
    const start = startOf.get(first) ?? starts[0];
    return { points: simplify([start.point, ...cells, found.goal.point]), targetSide: found.goal.side };
}

/** Grid lines halfway between neighbouring lines that are far apart, for routes between close nodes. */
function withMidlines(values: number[]): number[] {
    const out: number[] = [];
    values.forEach((v, i) => {
        if (i > 0 && v - values[i - 1] > 24) out.push(round((v + values[i - 1]) / 2));
        out.push(v);
    });
    return [...new Set(out)].sort((a, b) => a - b);
}

/** Length of the axis-parallel segment inside the box (its interior, not its boundary). */
function insideLength(x1: number, y1: number, x2: number, y2: number, b: Box): number {
    const left = b.x + 0.5;
    const right = b.x + b.width - 0.5;
    const top = b.y + 0.5;
    const bottom = b.y + b.height - 0.5;
    if (y1 === y2) {
        if (y1 <= top || y1 >= bottom) return 0;
        return Math.max(0, Math.min(Math.max(x1, x2), right) - Math.max(Math.min(x1, x2), left));
    }
    if (x1 <= left || x1 >= right) return 0;
    return Math.max(0, Math.min(Math.max(y1, y2), bottom) - Math.max(Math.min(y1, y2), top));
}

function round(value: number): number {
    return Math.round(value * 2) / 2;
}

/** Drops repeated points and points in the middle of a straight run. */
export function simplify(points: readonly Point[]): Point[] {
    const out: Point[] = [];
    for (const p of points) {
        const last = out[out.length - 1];
        if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
        out.push(p);
    }
    return out.filter((p, i) => {
        if (i === 0 || i === out.length - 1) return true;
        const a = out[i - 1];
        const b = out[i + 1];
        return !((Math.abs(a.x - p.x) < 0.01 && Math.abs(p.x - b.x) < 0.01) || (Math.abs(a.y - p.y) < 0.01 && Math.abs(p.y - b.y) < 0.01));
    });
}

/** Number of boxes a route passes through (their interiors). */
export function routeCrossings(route: readonly Point[], boxes: readonly Box[]): number {
    let count = 0;
    for (const b of boxes) {
        for (let i = 1; i < route.length; i++) {
            if (insideLength(route[i - 1].x, route[i - 1].y, route[i].x, route[i].y, b) > 1) {
                count++;
                break;
            }
        }
    }
    return count;
}

class MinHeap {
    private readonly keys: number[] = [];
    private readonly priorities: number[] = [];

    push(key: number, priority: number): void {
        this.keys.push(key);
        this.priorities.push(priority);
        let i = this.keys.length - 1;
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (this.priorities[parent] <= priority) break;
            this.swap(i, parent);
            i = parent;
        }
    }

    pop(): { key: number; priority: number } | undefined {
        if (!this.keys.length) return undefined;
        const top = { key: this.keys[0], priority: this.priorities[0] };
        const lastKey = this.keys.pop() ?? 0;
        const lastPriority = this.priorities.pop() ?? 0;
        if (this.keys.length) {
            this.keys[0] = lastKey;
            this.priorities[0] = lastPriority;
            let i = 0;
            for (;;) {
                const l = 2 * i + 1;
                const r = l + 1;
                let m = i;
                if (l < this.keys.length && this.priorities[l] < this.priorities[m]) m = l;
                if (r < this.keys.length && this.priorities[r] < this.priorities[m]) m = r;
                if (m === i) break;
                this.swap(i, m);
                i = m;
            }
        }
        return top;
    }

    private swap(a: number, b: number): void {
        [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
        [this.priorities[a], this.priorities[b]] = [this.priorities[b], this.priorities[a]];
    }
}
