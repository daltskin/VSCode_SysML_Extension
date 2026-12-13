/**
 * Layout of a Sequence View (8.2.3.9, `sequence-view`): lifelines side by
 * side, their heads along the top, each message on a row of its own below
 * the previous one, in the order the view builder gives them.
 *
 * - The gap between two lifelines fits the labels of the messages between
 *   them and the names of the events beside them.
 * - An event (a proxy, a filled dot) sits on its lifeline at its message's
 *   row, its name on the side away from the message.
 * - A message to its own lifeline is a loop to the right.
 * - A succession between two events of one lifeline is a bracket on its
 *   left; between lifelines it runs across at right angles.
 *
 * Deterministic and independent of ELK.
 */

import type { LayoutMetrics } from './metrics';
import { blockHeight, blockWidth, measureLines, measureNode, type MeasuredLine } from './measure';
import { frameAround, measureFrame, placed, type Box, type LaidOutDiagram, type LaidOutEdge, type LaidOutLabel, type LaidOutNode, type LaidOutPort, type Point } from './layout';
import type { TextMeasurer } from '../notation/text';
import type { DiagramGraph, GraphPort } from '../views/graph';

/** Space between lifelines beyond what their heads and labels need. */
const LIFELINE_GAP = 40;
/** Space between the heads and the first message. */
const FIRST_ROW = 36;
const ROW_HEIGHT = 40;
/** Room below the last message. */
const TAIL = 32;
const PROXY_SIZE = 10;
/** Width and height of a message's loop back to its own lifeline. */
const LOOP_WIDTH = 36;
const LOOP_HEIGHT = 18;
/** How far a succession's bracket stands off its lifeline. */
const BRACKET = 18;

export function layoutSequence(graph: DiagramGraph, measurer: TextMeasurer, metrics: LayoutMetrics): LaidOutDiagram {
    const lifelines = graph.nodes;
    const column = new Map<string, number>();
    const portOf = new Map<string, { port: GraphPort; lifeline: number }>();
    lifelines.forEach((node, i) => {
        column.set(node.id, i);
        for (const port of node.ports) portOf.set(port.id, { port, lifeline: i });
    });
    const columnOf = (end: string): number | undefined => column.get(end) ?? portOf.get(end)?.lifeline;
    const measures = lifelines.map(node => measureNode(node, measurer, metrics));
    const headHeight = Math.max(0, ...measures.map(m => m.height));
    const labelsOf = new Map(graph.edges.map(edge => [edge.id, edge.labels.map(label => measureLines(measurer, label.lines))]));
    const messages = graph.edges.filter(edge => edge.production === 'message'
        && columnOf(edge.source) !== undefined && columnOf(edge.target) !== undefined);

    // Rows: one per message, top to bottom.
    const rowOf = new Map<string, number>();
    let y = headHeight + FIRST_ROW;
    for (const message of messages) {
        const labels = labelsOf.get(message.id) ?? [];
        const labelHeight = labels.reduce((sum, lines) => sum + blockHeight(lines), 0);
        const loop = columnOf(message.source) === columnOf(message.target);
        y += Math.max(0, labelHeight - 14);
        rowOf.set(message.id, y);
        y += ROW_HEIGHT + (loop ? LOOP_HEIGHT : 0);
    }
    const bottom = messages.length ? y - ROW_HEIGHT + TAIL : headHeight + FIRST_ROW + TAIL;

    // Each event's row and side: the side away from its message.
    const eventRow = new Map<string, number>();
    const eventSide = new Map<string, 'left' | 'right'>();
    for (const message of messages) {
        const from = columnOf(message.source) as number;
        const to = columnOf(message.target) as number;
        const row = rowOf.get(message.id) as number;
        const place = (end: string, other: number, own: number, isTarget: boolean): void => {
            if (!portOf.has(end) || eventRow.has(end)) return;
            eventRow.set(end, row + (isTarget && own === other ? LOOP_HEIGHT : 0));
            eventSide.set(end, other > own ? 'left' : other < own ? 'right' : 'left');
        };
        place(message.source, to, from, false);
        place(message.target, from, to, true);
    }
    // A succession between two events of one lifeline is a bracket on the side of its first event's name,
    // so it stays clear of the messages; the names of the events it joins move out beyond it.
    const bracketSide = new Map<string, 'left' | 'right'>();
    const bracketed = new Set<string>();
    for (const edge of graph.edges) {
        if (edge.production !== 'sq-succession' || portOf.get(edge.source)?.lifeline !== portOf.get(edge.target)?.lifeline) continue;
        bracketSide.set(edge.id, eventSide.get(edge.source) ?? 'left');
        bracketed.add(edge.source);
        bracketed.add(edge.target);
    }
    const labelOffset = (portId: string): number => 4 + (bracketed.has(portId) ? BRACKET : 0);
    const eventLabels = new Map<string, MeasuredLine[]>();
    for (const [id, { port }] of portOf) eventLabels.set(id, measureLines(measurer, port.label));

    // Centres of the lifelines: far enough apart for heads, event names and message labels.
    const need = lifelines.slice(1).map((node, k) => {
        const i = k;
        const j = k + 1;
        let distance = measures[i].width / 2 + measures[j].width / 2 + LIFELINE_GAP;
        const outer = (index: number, side: 'left' | 'right'): number => Math.max(0, ...lifelines[index].ports
            .filter(port => eventSide.get(port.id) === side)
            .map(port => blockWidth(eventLabels.get(port.id) ?? []) + PROXY_SIZE + labelOffset(port.id)));
        distance = Math.max(distance, outer(i, 'right') + outer(j, 'left') + LIFELINE_GAP);
        // Loops to the right of lifeline i, with their labels beside them.
        for (const message of messages) {
            if (columnOf(message.source) !== i || columnOf(message.target) !== i) continue;
            distance = Math.max(distance, LOOP_WIDTH + 8 + blockWidth((labelsOf.get(message.id) ?? []).flat()) + LIFELINE_GAP / 2);
        }
        return distance;
    });
    // Messages between neighbours first, then wider spans take what they still lack from their last gap.
    const span = (edge: { source: string; target: string }): [number, number] => {
        const a = columnOf(edge.source) as number;
        const b = columnOf(edge.target) as number;
        return [Math.min(a, b), Math.max(a, b)];
    };
    for (const message of [...messages].sort((a, b) => (span(a)[1] - span(a)[0]) - (span(b)[1] - span(b)[0]))) {
        const [a, b] = span(message);
        if (a === b) continue;
        const width = Math.max(0, ...(labelsOf.get(message.id) ?? []).map(lines => blockWidth(lines))) + LIFELINE_GAP;
        const have = need.slice(a, b).reduce((sum, d) => sum + d, 0);
        if (have < width) need[b - 1] += width - have;
    }
    const centres: number[] = [];
    lifelines.forEach((_, i) => centres.push(i === 0 ? measures[0].width / 2 : centres[i - 1] + need[i - 1]));

    // Nodes: the lifeline's box spans its head and its line.
    const nodes: LaidOutNode[] = lifelines.map((node, i) => {
        const cx = centres[i];
        const box: Box = { x: cx - measures[i].width / 2, y: 0, width: measures[i].width, height: bottom };
        const ports: LaidOutPort[] = node.ports.map(port => {
            const row = eventRow.get(port.id) ?? bottom - TAIL / 2;
            const side = eventSide.get(port.id) ?? 'right';
            const portBox: Box = { x: cx - PROXY_SIZE / 2, y: row - PROXY_SIZE / 2, width: PROXY_SIZE, height: PROXY_SIZE };
            const lines = eventLabels.get(port.id) ?? [];
            const width = Math.ceil(blockWidth(lines));
            const height = blockHeight(lines);
            const labelBox: Box = {
                x: side === 'left' ? portBox.x - labelOffset(port.id) - width : portBox.x + PROXY_SIZE + labelOffset(port.id),
                y: row - 3 - height, width, height,
            };
            return { port, box: portBox, side, label: lines.length ? { box: labelBox, lines } : undefined, ports: [] };
        });
        return { node, box, measure: measures[i], children: [], ports };
    });

    const anchor = (end: string, towards: number): Point | undefined => {
        const index = columnOf(end);
        if (index === undefined) return undefined;
        const x = centres[index];
        const port = portOf.has(end) ? eventRow.get(end) : undefined;
        if (port === undefined) return { x, y: NaN };
        // A message meets an event at the edge of its dot.
        const toward = towards > x ? 1 : towards < x ? -1 : 1;
        return { x: x + toward * PROXY_SIZE / 2, y: port };
    };
    const labelAbove = (lines: readonly MeasuredLine[][], cx: number, lineY: number): Box[] => {
        let top = lineY - 3 - lines.reduce((sum, l) => sum + blockHeight(l), 0);
        return lines.map(l => {
            const width = Math.ceil(blockWidth(l));
            const box = { x: cx - width / 2, y: top, width, height: blockHeight(l) };
            top += box.height;
            return box;
        });
    };
    const edges: LaidOutEdge[] = [];
    for (const edge of graph.edges) {
        const measured = labelsOf.get(edge.id) ?? [];
        const from = columnOf(edge.source);
        const to = columnOf(edge.target);
        if (from === undefined || to === undefined) continue;
        let points: Point[];
        let boxes: Box[];
        if (edge.production === 'message') {
            const row = rowOf.get(edge.id) as number;
            const x1 = centres[from];
            const x2 = centres[to];
            const start = anchor(edge.source, from === to ? x1 + 1 : x2) as Point;
            const end = anchor(edge.target, from === to ? x1 + 1 : x1) as Point;
            if (from === to) {
                const right = x1 + LOOP_WIDTH;
                points = [{ x: start.x, y: row }, { x: right, y: row }, { x: right, y: row + LOOP_HEIGHT }, { x: end.x, y: row + LOOP_HEIGHT }];
                let top = row + LOOP_HEIGHT / 2 - measured.reduce((sum, l) => sum + blockHeight(l), 0) / 2;
                boxes = measured.map(l => {
                    const box = { x: right + 6, y: top, width: Math.ceil(blockWidth(l)), height: blockHeight(l) };
                    top += box.height;
                    return box;
                });
            } else {
                points = [{ x: start.x, y: row }, { x: end.x, y: row }];
                boxes = labelAbove(measured, (x1 + x2) / 2, row);
            }
        } else {
            const y1 = eventRow.get(edge.source);
            const y2 = eventRow.get(edge.target);
            if (y1 === undefined || y2 === undefined) continue;
            const x1 = centres[from];
            const x2 = centres[to];
            if (from === to) {
                const sign = bracketSide.get(edge.id) === 'right' ? 1 : -1;
                const out = x1 + sign * BRACKET;
                const at = x1 + sign * PROXY_SIZE / 2;
                points = [{ x: at, y: y1 }, { x: out, y: y1 }, { x: out, y: y2 }, { x: at, y: y2 }];
                let top = (y1 + y2) / 2 - measured.reduce((sum, l) => sum + blockHeight(l), 0) / 2;
                boxes = measured.map(l => {
                    const width = Math.ceil(blockWidth(l));
                    const box = { x: sign > 0 ? out + 4 : out - 4 - width, y: top, width, height: blockHeight(l) };
                    top += box.height;
                    return box;
                });
            } else {
                const mid = (x1 + x2) / 2;
                const toward = x2 > x1 ? 1 : -1;
                points = [{ x: x1 + toward * PROXY_SIZE / 2, y: y1 }, { x: mid, y: y1 }, { x: mid, y: y2 }, { x: x2 - toward * PROXY_SIZE / 2, y: y2 }];
                boxes = labelAbove(measured, mid, Math.min(y1, y2));
            }
        }
        const labels: LaidOutLabel[] = edge.labels.map((label, i) => ({ label, box: boxes[i], lines: measured[i] ?? [] }));
        edges.push({ edge, points, labels, jumps: [] });
    }

    // Into the frame: the content's top left at the frame's padding, below its name tab.
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = 0;
    const extend = (b: Box): void => {
        minX = Math.min(minX, b.x);
        maxX = Math.max(maxX, b.x + b.width);
        minY = Math.min(minY, b.y);
    };
    for (const node of nodes) {
        extend(node.box);
        for (const port of node.ports) if (port.label) extend(port.label.box);
    }
    for (const edge of edges) {
        for (const label of edge.labels) extend(label.box);
        for (const p of edge.points) extend({ x: p.x, y: p.y, width: 0, height: 0 });
    }
    if (!nodes.length) { minX = 0; maxX = 0; }
    const measure = measureFrame(graph, measurer, metrics);
    const dx = metrics.framePadding - minX;
    const dy = measure.contentTop - minY;
    const move = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
    const moveBox = (b: Box): Box => ({ ...b, ...move(b) });
    const movedNodes = nodes.map(node => ({
        ...node, box: moveBox(node.box),
        ports: node.ports.map(port => ({ ...port, box: moveBox(port.box), label: port.label && { ...port.label, box: moveBox(port.label.box) } })),
    }));
    const movedEdges = edges.map(edge => ({
        ...edge, points: edge.points.map(move), labels: edge.labels.map(label => ({ ...label, box: moveBox(label.box) })),
    }));
    const { frame, margin } = frameAround(measure, maxX - minX, bottom - minY, metrics);
    return placed(graph, frame, movedNodes, movedEdges, margin);
}
