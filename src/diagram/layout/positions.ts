/**
 * The layout of a view as placed by hand. A diagram is laid out
 * automatically; what the user changes is stored in a layout file beside the
 * model (`Camera.sysml` → `Camera.sysml.layout.json`), one entry per view, so
 * that it can be committed with the model:
 *
 * - `nodes`: a node's top-left corner relative to its parent node's top-left
 *   corner, or to the view frame's for a node at the top level, so a nested
 *   node moves with its parent; and its size, when it was resized.
 * - `ports`: the side of its node a port sits on and where along it (the
 *   distance of its centre from the side's top or left end).
 * - `labels`: how far a label was moved from its anchor: the middle of its
 *   edge (by length), the end it names, its port, or its symbol (fork1).
 * - `edges`: the bend points of an edge whose segments were dragged,
 *   relative to the view frame, from its source to its target.
 * - `hidden`: nodes and edges hidden from this view.
 * - `direction`: the direction chosen for this view in its toolbar (`down`,
 *   `right`), over the `sysml.diagrams.layoutDirection` setting.
 */

import type { LayoutDirection, PortSide } from '../views/graph';
import type { LaidOutDiagram, LaidOutNode, Point } from './layout';

export interface NodePosition {
    readonly x: number;
    readonly y: number;
    readonly width?: number;
    readonly height?: number;
}

export interface PortPlacement {
    readonly side: PortSide;
    readonly offset: number;
}

export interface LabelOffset {
    readonly dx: number;
    readonly dy: number;
}

/** What was placed by hand in one view. */
export interface ViewPositions {
    /** By graph node id. */
    readonly nodes: Readonly<Record<string, NodePosition>>;
    /** By graph port id. */
    readonly ports?: Readonly<Record<string, PortPlacement>>;
    /** By label key (`labelKey`). */
    readonly labels?: Readonly<Record<string, LabelOffset>>;
    /** By graph edge id. */
    readonly edges?: Readonly<Record<string, readonly Point[]>>;
    /** Graph node and edge ids. */
    readonly hidden?: readonly string[];
    /** Direction chosen for the view; absent: the setting's. */
    readonly direction?: LayoutDirection;
}

/** The content of a layout file. */
export interface LayoutFile {
    readonly version: 2;
    readonly views: Readonly<Record<string, ViewPositions>>;
}

export const LAYOUT_FILE_SUFFIX = '.layout.json';

export const EMPTY_LAYOUT_FILE: LayoutFile = { version: 2, views: {} };

const SIDES: readonly PortSide[] = ['left', 'right', 'top', 'bottom'];

/** Keys of movable labels. */
export const labelKey = {
    edge: (edgeId: string, index: number): string => `edge:${edgeId}:${index}`,
    port: (portId: string): string => `port:${portId}`,
    node: (nodeId: string): string => `node:${nodeId}`,
};

/** True when nothing was placed by hand. */
export function isEmptyPositions(positions: ViewPositions | undefined): boolean {
    return !positions || (!Object.keys(positions.nodes).length && !Object.keys(positions.ports ?? {}).length
        && !Object.keys(positions.labels ?? {}).length && !Object.keys(positions.edges ?? {}).length && !(positions.hidden ?? []).length
        && !positions.direction);
}

/** True when nodes, ports, labels or edges were placed by hand (hidden elements and the direction aside). */
export function hasPlacements(positions: ViewPositions | undefined): boolean {
    return !isEmptyPositions({ ...(positions ?? { nodes: {} }), hidden: undefined, direction: undefined });
}

/**
 * The view laid out in another direction (undefined: the setting's). What was
 * placed by hand was placed for the old direction and is let go; hidden elements stay hidden.
 */
export function withDirection(positions: ViewPositions | undefined, direction: ViewPositions['direction'] | undefined): ViewPositions {
    return compact({ nodes: {}, hidden: positions?.hidden, ...(direction ? { direction } : {}) });
}

/** A view's positions without anything placed by hand or hidden: only the direction chosen for it stays. */
export function withoutPlacements(positions: ViewPositions | undefined): ViewPositions | undefined {
    const kept = compact({ nodes: {}, ...(positions?.direction ? { direction: positions.direction } : {}) });
    return isEmptyPositions(kept) ? undefined : kept;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const record = (value: unknown): Record<string, unknown> | undefined =>
    value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

/** Reads a layout file (version 1 or 2), ignoring anything malformed rather than failing. */
export function parseLayoutFile(text: string): LayoutFile {
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        return EMPTY_LAYOUT_FILE;
    }
    const rawViews = record(record(data)?.views);
    if (!rawViews) return EMPTY_LAYOUT_FILE;
    const views: Record<string, ViewPositions> = {};
    for (const [viewId, rawView] of Object.entries(rawViews)) {
        const view = parseView(record(rawView));
        if (!isEmptyPositions(view)) views[viewId] = view;
    }
    return { version: 2, views };
}

function parseView(raw: Record<string, unknown> | undefined): ViewPositions {
    const nodes: Record<string, NodePosition> = {};
    for (const [id, p] of Object.entries(record(raw?.nodes) ?? {})) {
        const { x, y, width, height } = record(p) ?? {};
        if (!finite(x) || !finite(y)) continue;
        nodes[id] = finite(width) && finite(height) && width > 0 && height > 0 ? { x, y, width, height } : { x, y };
    }
    const ports: Record<string, PortPlacement> = {};
    for (const [id, p] of Object.entries(record(raw?.ports) ?? {})) {
        const { side, offset } = record(p) ?? {};
        if (SIDES.includes(side as PortSide) && finite(offset)) ports[id] = { side: side as PortSide, offset };
    }
    const labels: Record<string, LabelOffset> = {};
    for (const [key, l] of Object.entries(record(raw?.labels) ?? {})) {
        const { dx, dy } = record(l) ?? {};
        if (finite(dx) && finite(dy)) labels[key] = { dx, dy };
    }
    const edges: Record<string, Point[]> = {};
    for (const [id, route] of Object.entries(record(raw?.edges) ?? {})) {
        if (!Array.isArray(route) || route.length < 2) continue;
        const points = route.map(p => Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1]) ? { x: p[0], y: p[1] } : undefined);
        if (points.every((p): p is Point => !!p)) edges[id] = points;
    }
    const hidden = Array.isArray(raw?.hidden) ? [...new Set(raw.hidden.filter((id): id is string => typeof id === 'string'))].sort() : [];
    const direction = raw?.direction === 'down' || raw?.direction === 'right' || raw?.direction === 'auto' ? raw.direction : undefined;
    return compact({ nodes, ports, labels, edges, hidden, ...(direction ? { direction } : {}) });
}

/** Drops empty sections, so a view placed only by dragging nodes reads as before. */
function compact(view: ViewPositions): ViewPositions {
    return {
        nodes: view.nodes,
        ...(Object.keys(view.ports ?? {}).length ? { ports: view.ports } : {}),
        ...(Object.keys(view.labels ?? {}).length ? { labels: view.labels } : {}),
        ...(Object.keys(view.edges ?? {}).length ? { edges: view.edges } : {}),
        ...((view.hidden ?? []).length ? { hidden: view.hidden } : {}),
        ...(view.direction ? { direction: view.direction } : {}),
    };
}

/** Serializes with sorted keys and one entry per line, so version control shows small diffs. */
export function serializeLayoutFile(file: LayoutFile): string {
    const viewIds = Object.keys(file.views).sort();
    const lines = ['{', '  "version": 2,', '  "views": {'];
    const section = (name: string, entries: [string, string][], last: boolean): void => {
        lines.push(`      ${JSON.stringify(name)}: {`);
        entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
            .forEach(([key, value], i) => lines.push(`        ${JSON.stringify(key)}: ${value}${i < entries.length - 1 ? ',' : ''}`));
        lines.push(`      }${last ? '' : ','}`);
    };
    viewIds.forEach((viewId, v) => {
        const view = compact(file.views[viewId]);
        lines.push(`    ${JSON.stringify(viewId)}: {`);
        const sections: ((last: boolean) => void)[] = [
            last => section('nodes', Object.entries(view.nodes).map(([id, p]) => [id,
                p.width !== undefined && p.height !== undefined
                    ? `{ "x": ${p.x}, "y": ${p.y}, "width": ${p.width}, "height": ${p.height} }`
                    : `{ "x": ${p.x}, "y": ${p.y} }`]), last),
        ];
        const { ports, labels, edges, hidden, direction } = view;
        if (direction) sections.unshift(last => lines.push(`      "direction": ${JSON.stringify(direction)}${last ? '' : ','}`));
        if (ports) sections.push(last => section('ports', Object.entries(ports).map(([id, p]) => [id, `{ "side": ${JSON.stringify(p.side)}, "offset": ${p.offset} }`]), last));
        if (labels) sections.push(last => section('labels', Object.entries(labels).map(([key, l]) => [key, `{ "dx": ${l.dx}, "dy": ${l.dy} }`]), last));
        if (edges) sections.push(last => section('edges', Object.entries(edges).map(([id, route]) => [id, `[${route.map(p => `[${p.x}, ${p.y}]`).join(', ')}]`]), last));
        if (hidden) sections.push(last => lines.push(`      "hidden": [${hidden.map(id => JSON.stringify(id)).join(', ')}]${last ? '' : ','}`));
        sections.forEach((write, i) => write(i === sections.length - 1));
        lines.push(`    }${v < viewIds.length - 1 ? ',' : ''}`);
    });
    lines.push('  }', '}', '');
    return lines.join('\n');
}

/** A layout file with one view's positions replaced, or removed when `positions` is undefined or empty. */
export function withViewPositions(file: LayoutFile, viewId: string, positions: ViewPositions | undefined): LayoutFile {
    const views = { ...file.views };
    if (positions && !isEmptyPositions(positions)) views[viewId] = compact(positions);
    else delete views[viewId];
    return { version: 2, views };
}

/** True for the id itself and the ids of what lies inside it. */
const within = (id: string, nodeId: string): boolean => id === nodeId || id.startsWith(`${nodeId}.`) || id.startsWith(`${nodeId}::`);

/**
 * A view's positions without one node: its place and size, and those of the
 * nodes, ports and labels inside it.
 */
export function withoutNode(positions: ViewPositions, nodeId: string): ViewPositions {
    const keep = <T>(entries: Readonly<Record<string, T>> | undefined, idOf: (key: string) => string): Record<string, T> =>
        Object.fromEntries(Object.entries(entries ?? {}).filter(([key]) => !within(idOf(key), nodeId)));
    return compact({
        nodes: keep(positions.nodes, id => id),
        ports: keep(positions.ports, id => id),
        labels: keep(positions.labels, key => key.startsWith('edge:') ? '' : key.replace(/^(port|node):/, '')),
        edges: positions.edges,
        hidden: positions.hidden,
        ...(positions.direction ? { direction: positions.direction } : {}),
    });
}

/** A view's positions with nodes or edges hidden, or with everything hidden shown again. */
export function withHidden(positions: ViewPositions | undefined, ids: readonly string[] | 'none'): ViewPositions {
    const base = positions ?? { nodes: {} };
    const hidden = ids === 'none' ? [] : [...new Set([...(base.hidden ?? []), ...ids])].sort();
    return compact({ ...base, hidden });
}

/**
 * Nodes that can be dragged: every node except swimlanes and the regions of
 * a parallel state, which their container places.
 */
export function isMovable(node: LaidOutNode, parent?: LaidOutNode): boolean {
    return !(parent?.node.lanes || parent?.node.regions) && node.node.production !== 'lifeline';
}

/**
 * The positions of every movable node of a laid-out diagram, with `moved`
 * nodes shifted by the given offsets, keeping what else was placed by hand
 * (`previous`). Saving all positions when one node is dragged keeps the rest
 * of the diagram where it is when the model changes.
 */
export function snapshotPositions(
    layout: LaidOutDiagram, moved: Readonly<Record<string, Point>> = {}, grid = 0, previous?: ViewPositions,
): ViewPositions {
    const nodes: Record<string, NodePosition> = {};
    const snap = (value: number): number => grid > 0 ? Math.round(value / grid) * grid : Math.round(value);
    const visit = (node: LaidOutNode, origin: Point, parent?: LaidOutNode): void => {
        if (isMovable(node, parent)) {
            const offset = moved[node.node.id];
            const x = node.box.x - origin.x + (offset?.x ?? 0);
            const y = node.box.y - origin.y + (offset?.y ?? 0);
            const size = previous?.nodes[node.node.id]?.width !== undefined
                ? { width: Math.round(node.box.width), height: Math.round(node.box.height) } : {};
            nodes[node.node.id] = { ...(offset ? { x: snap(x), y: snap(y) } : { x: Math.round(x), y: Math.round(y) }), ...size };
        }
        for (const child of node.children) visit(child, node.box, node);
    };
    for (const node of layout.nodes) visit(node, layout.frame.box);
    return compact({ ...(previous ?? {}), nodes });
}
