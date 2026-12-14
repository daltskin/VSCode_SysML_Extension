/**
 * Swimlane layout (Table 15 "Perform Actions Swimlanes"): the lanes are
 * columns side by side, edge to edge and equally tall; the flow runs
 * downwards, one row per step, so a node sits in its performer's column at
 * the row of its place in the flow. Edges are routed orthogonally: down out
 * of the source, across in the gap above the target's row, down into the
 * target. Edges back up the flow go round the right of the lanes.
 *
 * Deterministic and independent of ELK: the layered algorithm cannot keep
 * compound lanes in columns while their contents flow across them.
 */

import type { Box, Point } from './geometry';

export interface LaneInput {
    readonly id: string;
    /** Lane name compartment («performer» part0.part1). */
    readonly headerWidth: number;
    readonly headerHeight: number;
    /** Nodes of the lane, in model order. */
    readonly nodes: readonly { readonly id: string; readonly width: number; readonly height: number }[];
}

export interface LaneEdgeInput {
    readonly id: string;
    readonly source: string;
    readonly target: string;
    readonly labels: readonly { readonly width: number; readonly height: number }[];
}

export interface LaneLayoutOptions {
    /** Offset of the lanes from the container top (its name compartment). */
    readonly top: number;
    /** Padding around the lanes inside the container. */
    readonly padding: number;
    /** Padding inside a lane around its nodes. */
    readonly lanePadding: number;
    /** Gap between rows (room for edges and their labels). */
    readonly rowGap: number;
    /** Gap between nodes of one row in one lane. */
    readonly nodeGap: number;
    /** Spacing between parallel edge segments. */
    readonly edgeSpacing: number;
    /** Minimum container width (its name compartment). */
    readonly minWidth: number;
}

export interface LaneLayout {
    readonly width: number;
    readonly height: number;
    /** Boxes relative to the container's top left corner. */
    readonly lanes: ReadonlyMap<string, Box>;
    readonly nodes: ReadonlyMap<string, Box>;
    readonly edges: ReadonlyMap<string, { readonly points: readonly Point[]; readonly labels: readonly Box[] }>;
}

export function layoutLanes(lanes: readonly LaneInput[], edges: readonly LaneEdgeInput[], options: LaneLayoutOptions): LaneLayout {
    const order = lanes.flatMap(lane => lane.nodes.map(node => node.id));
    const size = new Map(lanes.flatMap(lane => lane.nodes.map(node => [node.id, node] as const)));
    const flow = edges.filter(edge => size.has(edge.source) && size.has(edge.target) && edge.source !== edge.target);

    const rank = ranks(order, flow);
    const rows = Math.max(0, ...rank.values()) + 1;

    // Row heights over all lanes.
    const rowHeight = new Array<number>(rows).fill(0);
    for (const id of order) rowHeight[rank.get(id) ?? 0] = Math.max(rowHeight[rank.get(id) ?? 0], size.get(id)?.height ?? 0);
    const laneTop = options.top;
    const headerHeight = Math.max(0, ...lanes.map(lane => lane.headerHeight));
    const rowTop: number[] = [];
    let y = laneTop + headerHeight + options.lanePadding;
    for (let r = 0; r < rows; r++) {
        rowTop.push(y);
        y += rowHeight[r] + options.rowGap;
    }
    const lanesBottom = y - options.rowGap + options.lanePadding;

    // Lane widths: the widest row of the lane, or its name.
    const cells = new Map<string, string[][]>();
    for (const lane of lanes) {
        const byRow: string[][] = Array.from({ length: rows }, () => []);
        for (const node of lane.nodes) byRow[rank.get(node.id) ?? 0].push(node.id);
        cells.set(lane.id, byRow);
    }
    const rowWidth = (ids: readonly string[]): number =>
        ids.reduce((sum, id) => sum + (size.get(id)?.width ?? 0), 0) + Math.max(0, ids.length - 1) * options.nodeGap;
    const laneWidth = new Map(lanes.map(lane => [lane.id, Math.max(
        lane.headerWidth,
        ...(cells.get(lane.id) ?? []).map(rowWidth),
    ) + 2 * options.lanePadding]));
    // Lanes share the container's width when its name is wider.
    const total = [...laneWidth.values()].reduce((a, b) => a + b, 0);
    const spare = Math.max(0, options.minWidth - 2 * options.padding - total);
    if (spare > 0 && lanes.length) for (const lane of lanes) laneWidth.set(lane.id, (laneWidth.get(lane.id) ?? 0) + spare / lanes.length);

    const laneBoxes = new Map<string, Box>();
    const nodeBoxes = new Map<string, Box>();
    let x = options.padding;
    for (const lane of lanes) {
        const width = laneWidth.get(lane.id) ?? 0;
        laneBoxes.set(lane.id, { x, y: laneTop, width, height: lanesBottom - laneTop });
        (cells.get(lane.id) ?? []).forEach((ids, r) => {
            // A row's nodes are centred in the lane, so a flow within a lane runs straight down.
            let nx = x + (width - rowWidth(ids)) / 2;
            for (const id of ids) {
                const node = size.get(id);
                if (!node) continue;
                nodeBoxes.set(id, { x: nx, y: rowTop[r] + (rowHeight[r] - node.height) / 2, width: node.width, height: node.height });
                nx += node.width + options.nodeGap;
            }
        });
        x += width;
    }
    const lanesRight = x;

    // Edges.
    const routes = new Map<string, { points: Point[]; labels: Box[] }>();
    let detour = 0;
    for (const edge of flow) {
        const s = nodeBoxes.get(edge.source);
        const t = nodeBoxes.get(edge.target);
        if (!s || !t) continue;
        const sr = rank.get(edge.source) ?? 0;
        const tr = rank.get(edge.target) ?? 0;
        let points: Point[];
        if (tr > sr) {
            const sx = s.x + s.width / 2;
            const tx = t.x + t.width / 2;
            const start = { x: sx, y: s.y + s.height };
            const end = { x: tx, y: t.y };
            if (Math.abs(sx - tx) < 0.5) {
                points = [start, end];
            } else {
                // Across in the gap above the target's row.
                const cross = rowTop[tr] - options.rowGap / 2;
                points = [start, { x: sx, y: cross }, { x: tx, y: cross }, end];
            }
        } else {
            // Back up the flow (or across one row): round the right of the lanes.
            detour++;
            const out = lanesRight + options.edgeSpacing * detour;
            const start = { x: s.x + s.width, y: s.y + s.height / 2 };
            const end = { x: t.x + t.width, y: t.y + t.height / 2 };
            points = [start, { x: out, y: start.y }, { x: out, y: end.y }, end];
        }
        routes.set(edge.id, { points, labels: edge.labels.map((label, i) => labelBox(points, label, i)) });
    }
    const width = Math.max(options.minWidth, lanesRight + options.padding + options.edgeSpacing * detour + (detour ? options.edgeSpacing : 0));
    return { width, height: lanesBottom + options.padding, lanes: laneBoxes, nodes: nodeBoxes, edges: routes };
}

/**
 * Rows of the flow: longest path from the sources, edges back to a node
 * already on the path (loops) ignored. Unconnected nodes take the first row.
 */
function ranks(order: readonly string[], edges: readonly LaneEdgeInput[]): Map<string, number> {
    const out = new Map<string, string[]>();
    for (const edge of edges) out.set(edge.source, [...out.get(edge.source) ?? [], edge.target]);
    // Back edges by depth-first search from the nodes in model order.
    const back = new Set<string>();
    const state = new Map<string, 'open' | 'done'>();
    const visit = (id: string): void => {
        state.set(id, 'open');
        for (const next of out.get(id) ?? []) {
            if (state.get(next) === 'open') back.add(`${id}->${next}`);
            else if (!state.has(next)) visit(next);
        }
        state.set(id, 'done');
    };
    const hasIncoming = new Set(edges.map(edge => edge.target));
    for (const id of order.filter(id => !hasIncoming.has(id))) if (!state.has(id)) visit(id);
    for (const id of order) if (!state.has(id)) visit(id);
    const forward = edges.filter(edge => !back.has(`${edge.source}->${edge.target}`));
    const rank = new Map(order.map(id => [id, 0]));
    // Relax in topological order (at most n passes).
    for (let pass = 0; pass < order.length; pass++) {
        let changed = false;
        for (const edge of forward) {
            const next = (rank.get(edge.source) ?? 0) + 1;
            if (next > (rank.get(edge.target) ?? 0)) {
                rank.set(edge.target, next);
                changed = true;
            }
        }
        if (!changed) break;
    }
    return rank;
}

/** A label beside the edge's longest segment, right of a vertical one, above a horizontal one. */
function labelBox(points: readonly Point[], label: { width: number; height: number }, i: number): Box {
    let best = 0;
    let length = -1;
    for (let k = 0; k + 1 < points.length; k++) {
        const l = Math.abs(points[k + 1].x - points[k].x) + Math.abs(points[k + 1].y - points[k].y);
        if (l > length) { length = l; best = k; }
    }
    const a = points[best];
    const b = points[best + 1] ?? a;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const vertical = Math.abs(a.x - b.x) < 0.5;
    return vertical
        ? { x: mx + 4, y: my - label.height / 2 + i * label.height, width: label.width, height: label.height }
        : { x: mx - label.width / 2, y: my - label.height - 2 - i * label.height, width: label.width, height: label.height };
}
