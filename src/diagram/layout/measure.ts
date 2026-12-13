/**
 * Sizes of nodes and labels from their text, and the vertical positions of the
 * name compartment and compartment stack inside a node. The scene uses the same
 * numbers, so text lands where the layout reserved room for it.
 */

import { CATALOGUE, type NodeShape } from '../notation/catalogue';
import { lineWidth, type TextLine, type TextMeasurer } from '../notation/text';
import type { GraphCompartment, GraphNode } from '../views/graph';
import type { LayoutMetrics } from './metrics';

export interface MeasuredLine {
    readonly line: TextLine;
    readonly width: number;
    /** Baseline offset from the top of the block. */
    readonly baseline: number;
    readonly height: number;
}

export interface MeasuredCompartment {
    readonly compartment: GraphCompartment;
    /** Offset of the separator line from the node top. */
    readonly top: number;
    readonly height: number;
    readonly title: MeasuredLine;
    readonly rows: readonly MeasuredLine[];
}

export interface NodeMeasure {
    /** Content size (for a compound node: without its graphical compartment). */
    readonly width: number;
    readonly height: number;
    /** Height of the name compartment. */
    readonly headerHeight: number;
    readonly header: readonly MeasuredLine[];
    readonly compartments: readonly MeasuredCompartment[];
    /** Compartments at the bottom of the node, `top` measured from the start of the footer. */
    readonly footer?: readonly MeasuredCompartment[];
    /** Height of the footer compartments; not part of `height`. */
    readonly footerHeight?: number;
}

/** Lay out lines top to bottom; baselines at ~80% of each line height. */
export function measureLines(measurer: TextMeasurer, lines: readonly TextLine[], top = 0): MeasuredLine[] {
    let y = top;
    return lines.map(value => {
        const height = measurer.lineHeight(value.role);
        const measured = { line: value, width: lineWidth(measurer, value), baseline: y + Math.round(height * 0.78), height };
        y += height;
        return measured;
    });
}

export function blockWidth(lines: readonly MeasuredLine[]): number {
    return lines.reduce((max, l) => Math.max(max, l.width), 0);
}

export function blockHeight(lines: readonly MeasuredLine[]): number {
    return lines.reduce((sum, l) => sum + l.height, 0);
}

/**
 * Sizes of the symbols of 8.2.3.17 (Table 15): start, done and terminate
 * circles, fork/join bars across a flow running to the right, decision/merge
 * diamonds and the n-ary connection dot.
 */
const SYMBOL_SIZES: Readonly<Partial<Record<NodeShape, { width: number; height: number }>>> = {
    start: { width: 20, height: 20 },
    done: { width: 22, height: 22 },
    terminate: { width: 22, height: 22 },
    bar: { width: 7, height: 46 },
    diamond: { width: 28, height: 28 },
    dot: { width: 10, height: 10 },
    actor: { width: 26, height: 46 },
};

/** The node is drawn as a symbol (8.2.3.17), its name, if any, as a label outside it. */
export function symbolSize(node: GraphNode): { width: number; height: number } | undefined {
    const notation = CATALOGUE[node.production];
    return notation.kind === 'node' ? SYMBOL_SIZES[notation.shape] : undefined;
}

/** Width the send or accept flag takes from a node's top left corner (scene.ts `actionFlag`). */
export const ACTION_ICON_ROOM = 24;

/** Width the decomposition mark takes from a node's bottom right corner (scene.ts `rake`). */
export const DECOMPOSITION_MARK_ROOM = 22;

export function measureNode(node: GraphNode, measurer: TextMeasurer, metrics: LayoutMetrics): NodeMeasure {
    const symbol = symbolSize(node);
    if (symbol) {
        // The label is laid out outside the symbol; the header holds its lines.
        return { ...symbol, headerHeight: symbol.height, header: measureLines(measurer, node.header), compartments: [] };
    }
    if (node.production === 'framed-view') {
        // A view nested in a view: its name compartment is the frame's tab (Table 25).
        const tab = measureLines(measurer, node.header, metrics.frameTabPaddingY);
        const tabHeight = Math.ceil(blockHeight(tab) + 2 * metrics.frameTabPaddingY);
        return {
            width: Math.max(Math.ceil(blockWidth(tab) + 2 * metrics.frameTabPaddingX) + metrics.nestedPadding, metrics.minNodeWidth),
            height: tabHeight,
            headerHeight: tabHeight,
            header: tab,
            compartments: [],
        };
    }
    const header = measureLines(measurer, node.header, metrics.nodePaddingY);
    const headerHeight = Math.max(blockHeight(header) + 2 * metrics.nodePaddingY, node.compartments.length ? 0 : metrics.minNodeHeight);
    let width = blockWidth(header);
    let y = headerHeight;
    const measureCompartment = (compartment: GraphCompartment): MeasuredCompartment => {
        const top = y;
        const [title] = measureLines(measurer, [{ role: 'compartment-title', segments: [{ text: compartment.title, kind: 'plain' }] }], top + metrics.compartmentPaddingY);
        const rowLines = compartment.truncated
            ? [...compartment.rows, { role: 'ellipsis' as const, segments: [{ text: '…', kind: 'plain' as const }] }]
            : compartment.rows;
        const rows = measureLines(measurer, rowLines, top + metrics.compartmentPaddingY + title.height);
        const height = title.height + blockHeight(rows) + 2 * metrics.compartmentPaddingY;
        width = Math.max(width, title.width, blockWidth(rows));
        y += height;
        return { compartment, top, height, title, rows };
    };
    const compartments = node.compartments.map(measureCompartment);
    const bodyHeight = y;
    y = 0;
    const footer = (node.footer ?? []).map(measureCompartment);
    const footerHeight = y;
    y = bodyHeight;
    // Room for the decomposition mark (scene.ts `rake`) at the bottom right, clear of the text:
    // beside the centred name, or below the last compartment.
    const mark = node.classes.includes('sysml-has-decomposition');
    const icon = node.production === 'send-action-node' || node.production === 'accept-action-node';
    const sidePadding = (mark && !compartments.length) || icon
        ? Math.max(metrics.nodePaddingX, icon ? ACTION_ICON_ROOM : DECOMPOSITION_MARK_ROOM) : metrics.nodePaddingX;
    return {
        width: Math.max(Math.ceil(width + 2 * sidePadding), metrics.minNodeWidth),
        height: Math.max(Math.ceil(y + (mark && compartments.length ? DECOMPOSITION_MARK_ROOM - metrics.compartmentPaddingY : 0)), metrics.minNodeHeight),
        headerHeight,
        header,
        compartments,
        ...(footer.length ? { footer, footerHeight } : {}),
    };
}
