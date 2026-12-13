/**
 * Positions placed by hand. A diagram is laid out automatically; a node the
 * user has dragged keeps the position they gave it, stored in a layout file
 * beside the model (`Camera.sysml` → `Camera.sysml.layout.json`), one entry
 * per view, so that it can be committed with the model.
 *
 * A position is the node's top-left corner relative to its parent node's
 * top-left corner, or to the view frame's for a node at the top level, so a
 * nested node moves with its parent.
 */

import type { LaidOutDiagram, LaidOutNode, Point } from './layout';

export interface NodePosition { readonly x: number; readonly y: number }

/** Positions of one view, by graph node id. */
export interface ViewPositions {
    readonly nodes: Readonly<Record<string, NodePosition>>;
}

/** The content of a layout file. */
export interface LayoutFile {
    readonly version: 1;
    readonly views: Readonly<Record<string, ViewPositions>>;
}

export const LAYOUT_FILE_SUFFIX = '.layout.json';

export const EMPTY_LAYOUT_FILE: LayoutFile = { version: 1, views: {} };

/** Reads a layout file, ignoring anything malformed rather than failing. */
export function parseLayoutFile(text: string): LayoutFile {
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        return EMPTY_LAYOUT_FILE;
    }
    const views: Record<string, ViewPositions> = {};
    const rawViews = (data as { views?: unknown } | null)?.views;
    if (!rawViews || typeof rawViews !== 'object') return EMPTY_LAYOUT_FILE;
    for (const [viewId, rawView] of Object.entries(rawViews as Record<string, unknown>)) {
        const rawNodes = (rawView as { nodes?: unknown } | null)?.nodes;
        if (!rawNodes || typeof rawNodes !== 'object') continue;
        const nodes: Record<string, NodePosition> = {};
        for (const [nodeId, p] of Object.entries(rawNodes as Record<string, unknown>)) {
            const { x, y } = (p ?? {}) as { x?: unknown; y?: unknown };
            if (typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)) nodes[nodeId] = { x, y };
        }
        if (Object.keys(nodes).length) views[viewId] = { nodes };
    }
    return { version: 1, views };
}

/** Serializes with sorted keys and one node per line, so version control shows small diffs. */
export function serializeLayoutFile(file: LayoutFile): string {
    const viewIds = Object.keys(file.views).sort();
    const lines = ['{', '  "version": 1,', '  "views": {'];
    viewIds.forEach((viewId, v) => {
        const nodes = file.views[viewId].nodes;
        const nodeIds = Object.keys(nodes).sort();
        lines.push(`    ${JSON.stringify(viewId)}: {`, '      "nodes": {');
        nodeIds.forEach((nodeId, n) => {
            const p = nodes[nodeId];
            lines.push(`        ${JSON.stringify(nodeId)}: { "x": ${p.x}, "y": ${p.y} }${n < nodeIds.length - 1 ? ',' : ''}`);
        });
        lines.push('      }', `    }${v < viewIds.length - 1 ? ',' : ''}`);
    });
    lines.push('  }', '}', '');
    return lines.join('\n');
}

/** A layout file with one view's positions replaced, or removed when `positions` is undefined or empty. */
export function withViewPositions(file: LayoutFile, viewId: string, positions: ViewPositions | undefined): LayoutFile {
    const views = { ...file.views };
    if (positions && Object.keys(positions.nodes).length) views[viewId] = positions;
    else delete views[viewId];
    return { version: 1, views };
}

/** A view's positions without one node (and without the nodes inside it). */
export function withoutNode(positions: ViewPositions, nodeId: string): ViewPositions {
    const nodes: Record<string, NodePosition> = {};
    for (const [id, p] of Object.entries(positions.nodes)) {
        if (id === nodeId || id.startsWith(`${nodeId}.`) || id.startsWith(`${nodeId}::`)) continue;
        nodes[id] = p;
    }
    return { nodes };
}

/**
 * Nodes that can be dragged: every node except swimlanes and the regions of
 * a parallel state, which their container places.
 */
export function isMovable(node: LaidOutNode, parent?: LaidOutNode): boolean {
    return !(parent?.node.lanes || parent?.node.regions);
}

/**
 * The positions of every movable node of a laid-out diagram, with `moved`
 * nodes shifted by the given offsets. Saving all positions when one node is
 * dragged keeps the rest of the diagram where it is when the model changes.
 */
export function snapshotPositions(layout: LaidOutDiagram, moved: Readonly<Record<string, Point>> = {}, grid = 0): ViewPositions {
    const nodes: Record<string, NodePosition> = {};
    const snap = (value: number): number => grid > 0 ? Math.round(value / grid) * grid : Math.round(value);
    const visit = (node: LaidOutNode, origin: Point, parent?: LaidOutNode): void => {
        if (isMovable(node, parent)) {
            const offset = moved[node.node.id];
            const x = node.box.x - origin.x + (offset?.x ?? 0);
            const y = node.box.y - origin.y + (offset?.y ?? 0);
            nodes[node.node.id] = offset ? { x: snap(x), y: snap(y) } : { x: Math.round(x), y: Math.round(y) };
        }
        for (const child of node.children) visit(child, node.box, node);
    };
    for (const node of layout.nodes) visit(node, layout.frame.box);
    return { nodes };
}
