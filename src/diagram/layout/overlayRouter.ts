/**
 * Routes edges that must not influence the layered layout, such as
 * connections between parts of a tree view: drawn into a layout that was
 * computed without them. Each route is orthogonal (8.2.3.1) and is chosen
 * from a few candidate shapes, preferring one that crosses no node.
 */

import type { Box, Point } from './geometry';

export interface OverlayRouteOptions {
    /** Boxes the route should avoid (every node except the two ends and their ancestors). */
    readonly obstacles: readonly Box[];
    /** Index of this edge among the overlay edges, to keep parallel channels apart. */
    readonly slot: number;
    /** Distance between parallel channels and from nodes. */
    readonly spacing: number;
    /** Sizes of the edge's labels, placed beside the route. */
    readonly labels?: readonly { readonly width: number; readonly height: number }[];
    /** Boxes labels must not cover besides the obstacles (labels placed earlier). */
    readonly labelObstacles?: readonly Box[];
}

export interface OverlayRoute {
    readonly points: Point[];
    readonly labels: Box[];
}

/**
 * A route from the source box to the target box, ends on their boundaries.
 * Among the candidate shapes the first is taken that crosses no node and
 * leaves room for its labels; failing that, the one with the fewest conflicts.
 */
export function routeOverlayEdge(source: Box, target: Box, options: OverlayRouteOptions): OverlayRoute {
    const labelBlockers = [...options.obstacles, source, target, ...(options.labelObstacles ?? [])];
    let best: OverlayRoute | undefined;
    let bestCost = Number.POSITIVE_INFINITY;
    for (const points of candidateRoutes(source, target, options)) {
        const placed: Box[] = [];
        let cost = crossings(points, options.obstacles) * 10;
        for (const size of options.labels ?? []) {
            const { box, collisions } = placeLabel(points, size.width, size.height, [...labelBlockers, ...placed]);
            placed.push(box);
            cost += collisions;
        }
        if (cost < bestCost) {
            best = { points, labels: placed };
            bestCost = cost;
            if (cost === 0) break;
        }
    }
    return best ?? { points: [], labels: [] };
}

function candidateRoutes(s: Box, t: Box, { slot, spacing }: OverlayRouteOptions): Point[][] {
    const routes: Point[][] = [];
    const sBottom = s.y + s.height;
    const tBottom = t.y + t.height;
    const sRight = s.x + s.width;
    const tRight = t.x + t.width;
    // Ends spread a little per slot so parallel routes do not share a line.
    const nudge = ((slot % 5) - 2) * 4;
    const sx = s.x + s.width / 2 + nudge;
    const tx = t.x + t.width / 2 + nudge;

    // Side by side with overlapping rows: one horizontal line.
    const overlapTop = Math.max(s.y, t.y);
    const overlapBottom = Math.min(sBottom, tBottom);
    if (overlapBottom - overlapTop > 4) {
        const y = (overlapTop + overlapBottom) / 2;
        routes.push(sRight <= t.x ? [{ x: sRight, y }, { x: t.x, y }] : [{ x: s.x, y }, { x: tRight, y }]);
    }
    // One above the other with overlapping columns: one vertical line.
    const overlapLeft = Math.max(s.x, t.x);
    const overlapRight = Math.min(sRight, tRight);
    if (overlapRight - overlapLeft > 4) {
        const x = (overlapLeft + overlapRight) / 2;
        if (sBottom <= t.y) routes.push([{ x, y: sBottom }, { x, y: t.y }]);
        else if (tBottom <= s.y) routes.push([{ x, y: s.y }, { x, y: tBottom }]);
    }
    // Different rows: down (or up), across in the gap between them, down (or up).
    if (sBottom <= t.y) {
        const y = (sBottom + t.y) / 2;
        routes.push([{ x: sx, y: sBottom }, { x: sx, y }, { x: tx, y }, { x: tx, y: t.y }]);
    } else if (tBottom <= s.y) {
        const y = (tBottom + s.y) / 2;
        routes.push([{ x: sx, y: s.y }, { x: sx, y }, { x: tx, y }, { x: tx, y: tBottom }]);
    }
    // A channel below both, then one above both.
    const below = Math.max(sBottom, tBottom) + spacing * (1 + slot % 4);
    routes.push([{ x: sx, y: sBottom }, { x: sx, y: below }, { x: tx, y: below }, { x: tx, y: tBottom }]);
    const above = Math.min(s.y, t.y) - spacing * (1 + slot % 4);
    routes.push([{ x: sx, y: s.y }, { x: sx, y: above }, { x: tx, y: above }, { x: tx, y: t.y }]);
    return routes.map(simplify);
}

/** Number of obstacle boxes a route passes through. */
function crossings(route: readonly Point[], obstacles: readonly Box[]): number {
    let count = 0;
    for (const box of obstacles) {
        for (let i = 1; i < route.length; i++) {
            if (segmentHitsBox(route[i - 1], route[i], box)) {
                count++;
                break;
            }
        }
    }
    return count;
}

function segmentHitsBox(a: Point, b: Point, box: Box): boolean {
    const inset = 1;
    const left = box.x + inset;
    const right = box.x + box.width - inset;
    const top = box.y + inset;
    const bottom = box.y + box.height - inset;
    if (Math.abs(a.y - b.y) < 0.01) {
        const [x1, x2] = a.x < b.x ? [a.x, b.x] : [b.x, a.x];
        return a.y > top && a.y < bottom && x2 > left && x1 < right;
    }
    const [y1, y2] = a.y < b.y ? [a.y, b.y] : [b.y, a.y];
    return a.x > left && a.x < right && y2 > top && y1 < bottom;
}

function simplify(points: Point[]): Point[] {
    return points.filter((p, i) => {
        if (i === 0 || i === points.length - 1) return true;
        const prev = points[i - 1];
        const next = points[i + 1];
        const collinear = (Math.abs(prev.x - p.x) < 0.01 && Math.abs(p.x - next.x) < 0.01)
            || (Math.abs(prev.y - p.y) < 0.01 && Math.abs(p.y - next.y) < 0.01);
        const repeated = Math.abs(prev.x - p.x) < 0.01 && Math.abs(prev.y - p.y) < 0.01;
        return !collinear && !repeated;
    });
}

/**
 * Where to put a label: beside the middle of a segment, longest segments
 * first, above or below a horizontal segment and right or left of a vertical
 * one. Returns the first place that covers nothing, else the least bad one.
 */
export function placeLabel(route: readonly Point[], width: number, height: number, blockers: readonly Box[], offset = 4): { box: Box; collisions: number } {
    const segments = route.slice(1).map((b, i) => ({ a: route[i], b, length: Math.abs(b.x - route[i].x) + Math.abs(b.y - route[i].y) }))
        .sort((s1, s2) => s2.length - s1.length);
    let best: { box: Box; collisions: number } | undefined;
    for (const { a, b } of segments) {
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const places: Box[] = Math.abs(a.y - b.y) < 0.01
            ? [{ x: mid.x - width / 2, y: mid.y - height - offset, width, height }, { x: mid.x - width / 2, y: mid.y + offset, width, height }]
            : [{ x: mid.x + offset, y: mid.y - height / 2, width, height }, { x: mid.x - width - offset, y: mid.y - height / 2, width, height }];
        for (const box of places) {
            const collisions = blockers.filter(other => boxesOverlap(box, other)).length;
            if (!best || collisions < best.collisions) best = { box, collisions };
            if (collisions === 0) return best;
        }
    }
    return best ?? { box: { x: route[0]?.x ?? 0, y: route[0]?.y ?? 0, width, height }, collisions: 0 };
}

function boxesOverlap(a: Box, b: Box): boolean {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** A label at one end of a route (end names, multiplicities): beside the segment that meets the end. */
export function endLabel(route: readonly Point[], atSource: boolean, width: number, height: number, blockers: readonly Box[]): Box {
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
