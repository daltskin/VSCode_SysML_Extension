/**
 * Line jumps: "lines may have semicircle jumps where they cross other lines"
 * (SysML v2 8.2.3.1). For orthogonal routes, the horizontal segment jumps over
 * the vertical one at every proper crossing.
 */

export interface LineJump {
    readonly x: number;
    readonly y: number;
    /** Index of the segment (points[i] → points[i+1]) that carries the jump. */
    readonly segment: number;
}

interface P { readonly x: number; readonly y: number }

const EPS = 0.5;

export function findLineJumps(routes: readonly (readonly P[])[], radius: number): LineJump[][] {
    const jumps: LineJump[][] = routes.map(() => []);
    for (let a = 0; a < routes.length; a++) {
        for (let b = 0; b < routes.length; b++) {
            if (a === b) continue;
            const ra = routes[a];
            const rb = routes[b];
            for (let i = 0; i + 1 < ra.length; i++) {
                const h1 = ra[i];
                const h2 = ra[i + 1];
                if (Math.abs(h1.y - h2.y) > EPS) continue; // a's segment must be horizontal
                const y = h1.y;
                const minX = Math.min(h1.x, h2.x);
                const maxX = Math.max(h1.x, h2.x);
                for (let j = 0; j + 1 < rb.length; j++) {
                    const v1 = rb[j];
                    const v2 = rb[j + 1];
                    if (Math.abs(v1.x - v2.x) > EPS) continue; // b's segment must be vertical
                    const x = v1.x;
                    const minY = Math.min(v1.y, v2.y);
                    const maxY = Math.max(v1.y, v2.y);
                    // Proper crossing, away from both segments' ends (bends and endpoints are not crossings).
                    if (x <= minX + radius || x >= maxX - radius) continue;
                    if (y <= minY + EPS || y >= maxY - EPS) continue;
                    if (!jumps[a].some(jump => jump.segment === i && Math.abs(jump.x - x) < 2 * radius)) {
                        jumps[a].push({ x, y, segment: i });
                    }
                }
            }
        }
    }
    for (const list of jumps) list.sort((p, q) => p.segment - q.segment || p.x - q.x);
    return jumps;
}

/**
 * SVG path data for a route with jumps: straight segments, and a semicircle of
 * the given radius at each jump, bulging upwards.
 */
export function routePath(points: readonly P[], jumps: readonly LineJump[], radius: number): string {
    if (!points.length) return '';
    const fmt = (n: number): string => (Math.round(n * 100) / 100).toString();
    const parts = [`M${fmt(points[0].x)},${fmt(points[0].y)}`];
    for (let i = 0; i + 1 < points.length; i++) {
        const start = points[i];
        const end = points[i + 1];
        const forward = end.x >= start.x;
        const onSegment = jumps.filter(jump => jump.segment === i)
            .sort((p, q) => forward ? p.x - q.x : q.x - p.x);
        for (const jump of onSegment) {
            const before = forward ? jump.x - radius : jump.x + radius;
            const after = forward ? jump.x + radius : jump.x - radius;
            parts.push(`L${fmt(before)},${fmt(jump.y)}`);
            // sweep so the arc bulges towards negative y (up) in both directions
            parts.push(`A${fmt(radius)},${fmt(radius)} 0 0 ${forward ? 1 : 0} ${fmt(after)},${fmt(jump.y)}`);
        }
        parts.push(`L${fmt(end.x)},${fmt(end.y)}`);
    }
    return parts.join(' ');
}
