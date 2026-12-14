/**
 * Turns a laid-out diagram into a scene: plain drawing primitives with
 * semantic CSS classes, plus a summary per node and edge that tests check
 * against the specification. All notation decisions (shape, corners, dashing,
 * end markers, separators, text placement) are made here from the catalogue.
 */

import type { Box, LaidOutDiagram, LaidOutEdge, LaidOutNode, LaidOutPort, Point } from '../layout/layout';
import { routePath } from '../layout/lineJumps';
import type { MeasuredLine } from '../layout/measure';
import type { LayoutMetrics } from '../layout/metrics';
import { slug } from '../core/graph';
import { CATALOGUE, type Corner, type EdgeNotation, type MarkerKind, type NodeNotation, type Production } from '../notation/catalogue';
import type { LineRole, TextLine, TextSegment } from '../notation/text';
import { lineText } from '../notation/text';

export type SceneItem = SceneGroup | SceneRect | ScenePath | SceneCircle | SceneText;

export interface SceneGroup {
    readonly type: 'g';
    readonly classes: readonly string[];
    readonly attrs: Readonly<Record<string, string>>;
    readonly items: readonly SceneItem[];
}

export interface SceneRect {
    readonly type: 'rect';
    readonly x: number; readonly y: number; readonly width: number; readonly height: number;
    readonly rx: number;
    readonly dash?: string;
    readonly classes: readonly string[];
}

export interface ScenePath {
    readonly type: 'path';
    readonly d: string;
    readonly dash?: string;
    readonly classes: readonly string[];
}

export interface SceneCircle {
    readonly type: 'circle';
    readonly cx: number; readonly cy: number; readonly r: number;
    readonly classes: readonly string[];
}

export interface SceneText {
    readonly type: 'text';
    readonly x: number; readonly y: number;
    readonly anchor: 'start' | 'middle' | 'end';
    readonly role: LineRole;
    readonly segments: readonly TextSegment[];
    readonly classes: readonly string[];
    /** Degrees about (x, y); -90 for the vertical label of a port with nested ports. */
    readonly rotate?: number;
}

/** What a test needs to know about a drawn node, without parsing SVG. */
export interface SceneNodeInfo {
    readonly id: string;
    readonly production: Production;
    readonly elementId?: string;
    readonly corner: Corner;
    readonly dashed: boolean;
    readonly box: Box;
    readonly header: readonly TextLine[];
    readonly compartments: readonly { readonly title: string; readonly rows: readonly TextLine[] }[];
    readonly parentId?: string;
}

export interface ScenePortInfo {
    readonly id: string;
    readonly production: Production;
    readonly nodeId: string;
    readonly side: string;
    readonly direction?: string;
    readonly glyph: 'in' | 'out' | 'inout' | 'none';
    readonly dashed: boolean;
    readonly box: Box;
    readonly label: string;
    readonly labelBox?: Box;
}

export interface SceneEdgeInfo {
    readonly id: string;
    readonly production: Production;
    readonly source: string;
    readonly target: string;
    readonly line: 'solid' | 'dashed';
    readonly sourceMarker: MarkerKind;
    readonly targetMarker: MarkerKind;
    readonly points: readonly Point[];
    readonly labels: readonly string[];
    readonly jumps: number;
}

export interface Scene {
    readonly width: number;
    readonly height: number;
    readonly items: readonly SceneItem[];
    readonly frame: { readonly tab: string; readonly infoTopRight: readonly string[]; readonly infoBottomRight: readonly string[]; readonly box: Box };
    readonly nodes: readonly SceneNodeInfo[];
    readonly ports: readonly ScenePortInfo[];
    readonly edges: readonly SceneEdgeInfo[];
}

export const NODE_DASH = '5 3';
export const EDGE_DASH = '6 4';

export function buildScene(diagram: LaidOutDiagram, metrics: LayoutMetrics): Scene {
    const nodes: SceneNodeInfo[] = [];
    const ports: ScenePortInfo[] = [];
    const edges: SceneEdgeInfo[] = [];
    const items: SceneItem[] = [];

    items.push(frameGroup(diagram, metrics));
    const nodeLayer: SceneItem[] = [];
    for (const node of diagram.nodes) nodeLayer.push(nodeGroup(node, metrics, nodes, ports));
    const drawnMarkers = new Set<string>();
    const edgeLayer: SceneItem[] = diagram.edges.map(edge => edgeGroup(edge, metrics, edges, drawnMarkers));
    items.push(group(['sysml-layer-nodes'], {}, nodeLayer));
    items.push(group(['sysml-layer-edges'], {}, edgeLayer));

    const frame = diagram.frame;
    return {
        width: diagram.width,
        height: diagram.height,
        items,
        frame: {
            tab: diagram.graph.frame.tab.map(lineText).join(' '),
            infoTopRight: diagram.graph.frame.infoTopRight.map(lineText),
            infoBottomRight: diagram.graph.frame.infoBottomRight.map(lineText),
            box: frame.box,
        },
        nodes,
        ports,
        edges,
    };
}

function group(classes: string[], attrs: Record<string, string>, groupItems: SceneItem[]): SceneGroup {
    return { type: 'g', classes, attrs, items: groupItems };
}

function text(x: number, y: number, anchor: SceneText['anchor'], value: TextLine, classes: string[] = []): SceneText {
    return { type: 'text', x: round(x), y: round(y), anchor, role: value.role, segments: value.segments, classes: ['sysml-line', `sysml-line--${value.role}`, ...classes] };
}

function linesAt(lines: readonly MeasuredLine[], box: Box, align: 'center' | 'left' | 'right', padX: number): SceneText[] {
    return lines.map(l => {
        const x = align === 'center' ? box.x + box.width / 2 : align === 'left' ? box.x + padX : box.x + box.width - padX;
        return text(x, box.y + l.baseline, align === 'center' ? 'middle' : align === 'left' ? 'start' : 'end', l.line);
    });
}

// ---------------------------------------------------------------- frame

function frameGroup(diagram: LaidOutDiagram, metrics: LayoutMetrics): SceneGroup {
    const frame = diagram.frame;
    const b = frame.box;
    const t = frame.tab.box;
    const r = Math.min(8, t.height / 2);
    const frameItems: SceneItem[] = [
        { type: 'rect', x: b.x, y: b.y, width: b.width, height: b.height, rx: 4, classes: ['sysml-frame-border'] },
        // Name tab: top-left, bottom-right corner rounded (Table 25, framed-view).
        {
            type: 'path', classes: ['sysml-frame-tab'],
            d: `M${t.x},${t.y} H${t.x + t.width} V${t.y + t.height - r} A${r},${r} 0 0 1 ${t.x + t.width - r},${t.y + t.height} H${t.x} Z`,
        },
        ...linesAt(frame.tab.lines, t, 'left', metrics.frameTabPaddingX),
    ];
    const info = (part: LaidOutDiagram['frame']['infoTopRight'], cls: string): void => {
        if (!part) return;
        frameItems.push(group(['sysml-frame-info', cls], {}, [
            { type: 'rect', x: part.box.x, y: part.box.y, width: part.box.width, height: part.box.height, rx: 0, classes: ['sysml-frame-info-box'] },
            ...linesAt(part.lines, part.box, 'left', metrics.frameTabPaddingX),
        ]));
    };
    info(frame.infoTopRight, 'sysml-frame-info--tr');
    info(frame.infoBottomRight, 'sysml-frame-info--br');
    return group(['sysml-frame'], { 'data-view': diagram.graph.frame.viewId, 'data-production': diagram.graph.frame.production }, frameItems);
}

// ---------------------------------------------------------------- nodes

function nodeGroup(
    laid: LaidOutNode, metrics: LayoutMetrics, nodes: SceneNodeInfo[], ports: ScenePortInfo[], parentId?: string,
): SceneGroup {
    if (laid.node.production === 'framed-view') return nestedFrameGroup(laid, metrics, nodes, ports, parentId);
    const { node, box, measure } = laid;
    const notation = CATALOGUE[node.production] as NodeNotation;
    if (notation.shape === 'lifeline') return lifelineGroup(laid, notation, metrics, nodes, ports, parentId);
    if (notation.shape !== 'rect') return symbolGroup(laid, notation, nodes, parentId);
    const rounded = notation.corner === 'rounded';
    const rx = rounded ? metrics.cornerRadius : 0;
    const dash = notation.dashed ? NODE_DASH : undefined;
    const groupItems: SceneItem[] = [];

    groupItems.push({ type: 'rect', x: box.x, y: box.y, width: box.width, height: box.height, rx, dash, classes: ['sysml-node-shape'] });
    // Header band: CSS may fill it per category; transparent by default.
    groupItems.push({ type: 'path', d: headerPath(box, measure.headerHeight, rx, measure.compartments.length > 0 || node.children.length > 0), classes: ['sysml-node-header'] });
    const headerBox = { x: box.x, y: box.y, width: box.width, height: measure.headerHeight };
    groupItems.push(...linesAt(measure.header, headerBox, 'center', metrics.nodePaddingX));

    // Footer compartments are measured from their own top, at the bottom of the node.
    const footerTop = box.height - (measure.footerHeight ?? 0);
    const placed = [
        ...measure.compartments.map(compartment => ({ compartment, offset: 0 })),
        ...(measure.footer ?? []).map(compartment => ({ compartment, offset: footerTop })),
    ];
    for (const { compartment, offset } of placed) {
        const top = box.y + offset + compartment.top;
        const cItems: SceneItem[] = [
            { type: 'path', d: `M${round(box.x)},${round(top)} H${round(box.x + box.width)}`, classes: ['sysml-compartment-separator'] },
            text(box.x + box.width / 2, box.y + offset + compartment.title.baseline, 'middle', compartment.title.line),
            ...compartment.rows.map(row => text(box.x + metrics.nodePaddingX, box.y + offset + row.baseline, 'start', row.line)),
        ];
        groupItems.push(group(['sysml-compartment'], {
            'data-compartment': compartment.compartment.title, 'data-production': compartment.compartment.production,
        }, cItems));
    }

    if (node.classes.includes('sysml-has-decomposition')) groupItems.push(rake(box));
    if (notation.icon) groupItems.push(actionFlag(box, notation.icon));

    nodes.push({
        id: node.id, production: node.production, elementId: node.elementId, corner: notation.corner,
        dashed: notation.dashed, box, header: node.header, parentId,
        compartments: [...node.compartments, ...node.footer ?? []].map(c => ({ title: c.title, rows: c.rows })),
    });

    for (const child of laid.children) groupItems.push(nodeGroup(child, metrics, nodes, ports, node.id));
    for (const port of laid.ports) groupItems.push(portGroup(port, node.id, metrics, ports));

    const kindClass = `sysml-${node.production}`;
    return group(['sysml-node', kindClass, `sysml-category-${notation.category}`, ...node.classes], {
        'data-id': node.id,
        'data-production': node.production,
        ...(node.elementId ? { 'data-element': node.elementId } : {}),
    }, groupItems);
}

/**
 * A symbol of 8.2.3.17 (Table 15): start (filled circle), done (bull's-eye),
 * terminate (circle with a cross), fork/join (filled bar), decision/merge
 * (hollow diamond), with its name, if any, above it.
 */
function symbolGroup(laid: LaidOutNode, notation: NodeNotation, nodes: SceneNodeInfo[], parentId?: string): SceneGroup {
    const { node, box } = laid;
    const cx = round(box.x + box.width / 2);
    const cy = round(box.y + box.height / 2);
    const r = Math.min(box.width, box.height) / 2;
    const items: SceneItem[] = [];
    switch (notation.shape) {
        case 'start':
        case 'dot':
            items.push({ type: 'circle', cx, cy, r: round(r), classes: ['sysml-node-shape', 'sysml-symbol--filled'] });
            break;
        case 'done':
            items.push({ type: 'circle', cx, cy, r: round(r), classes: ['sysml-node-shape', 'sysml-symbol--hollow'] });
            items.push({ type: 'circle', cx, cy, r: round(r * 0.6), classes: ['sysml-symbol-inner', 'sysml-symbol--filled'] });
            break;
        case 'terminate': {
            const d = round(r * 0.7071);
            items.push({ type: 'circle', cx, cy, r: round(r), classes: ['sysml-node-shape', 'sysml-symbol--hollow'] });
            items.push({ type: 'path', d: `M${cx - d},${cy - d} L${cx + d},${cy + d} M${cx + d},${cy - d} L${cx - d},${cy + d}`, classes: ['sysml-symbol-cross'] });
            break;
        }
        case 'bar':
            items.push({ type: 'rect', x: box.x, y: box.y, width: box.width, height: box.height, rx: 0, classes: ['sysml-node-shape', 'sysml-symbol--filled'] });
            break;
        case 'actor': {
            // Stick figure (8.2.3.21 actor): a head, a body, arms and legs.
            const head = box.width * 0.24;
            const top = round(box.y + head);
            const neck = box.y + 2 * head;
            const hip = box.y + box.height * 0.66;
            const arms = box.y + box.height * 0.44;
            items.push({ type: 'circle', cx, cy: top, r: round(head), classes: ['sysml-node-shape', 'sysml-actor-head'] });
            items.push({
                type: 'path', classes: ['sysml-actor-figure'],
                d: `M${cx},${round(neck)} V${round(hip)} M${round(box.x)},${round(arms)} H${round(box.x + box.width)} `
                    + `M${round(box.x + 2)},${round(box.y + box.height)} L${cx},${round(hip)} L${round(box.x + box.width - 2)},${round(box.y + box.height)}`,
            });
            break;
        }
        case 'diamond':
            items.push({
                type: 'path', classes: ['sysml-node-shape', 'sysml-symbol--hollow'],
                d: `M${cx},${round(box.y)} L${round(box.x + box.width)},${cy} L${cx},${round(box.y + box.height)} L${round(box.x)},${cy} Z`,
            });
            break;
    }
    if (laid.label) items.push(group(['sysml-symbol-label'], { 'data-label': `node:${node.id}` }, linesAt(laid.label.lines, laid.label.box, 'center', 0)));
    nodes.push({
        id: node.id, production: node.production, elementId: node.elementId, corner: notation.corner,
        dashed: notation.dashed, box, header: node.header, parentId, compartments: [],
    });
    return group(['sysml-node', 'sysml-symbol', `sysml-${node.production}`, `sysml-category-${notation.category}`, ...node.classes], {
        'data-id': node.id,
        'data-production': node.production,
        ...(node.elementId ? { 'data-element': node.elementId } : {}),
    }, items);
}

/**
 * A lifeline of a sequence view (8.2.3.9 `lifeline`): the occurrence's head
 * node (`sq-part`, a rounded rectangle with its name compartment) and a
 * dashed line down from it, with its events on it as proxies.
 */
function lifelineGroup(
    laid: LaidOutNode, notation: NodeNotation, metrics: LayoutMetrics, nodes: SceneNodeInfo[], ports: ScenePortInfo[], parentId?: string,
): SceneGroup {
    const { node, box, measure } = laid;
    const head = { x: box.x, y: box.y, width: box.width, height: measure.height };
    const cx = round(box.x + box.width / 2);
    const items: SceneItem[] = [
        { type: 'path', d: `M${cx},${round(head.y + head.height)} V${round(box.y + box.height)}`, dash: NODE_DASH, classes: ['sysml-lifeline-line'] },
        { type: 'rect', ...head, rx: metrics.cornerRadius, classes: ['sysml-node-shape'] },
        { type: 'path', d: headerPath(head, measure.headerHeight, metrics.cornerRadius, false), classes: ['sysml-node-header'] },
        ...linesAt(measure.header, { ...head, height: measure.headerHeight }, 'center', metrics.nodePaddingX),
    ];
    nodes.push({
        id: node.id, production: node.production, elementId: node.elementId, corner: notation.corner,
        dashed: notation.dashed, box, header: node.header, parentId, compartments: [],
    });
    for (const port of laid.ports) items.push(portGroup(port, node.id, metrics, ports));
    return group(['sysml-node', 'sysml-lifeline', `sysml-category-${notation.category}`, ...node.classes], {
        'data-id': node.id,
        'data-production': node.production,
        ...(node.elementId ? { 'data-element': node.elementId } : {}),
    }, items);
}

/** A view nested in the diagram (Table 25 "General View"): a frame with a name tab, its contents inside. */
function nestedFrameGroup(
    laid: LaidOutNode, metrics: LayoutMetrics, nodes: SceneNodeInfo[], ports: ScenePortInfo[], parentId?: string,
): SceneGroup {
    const { node, box, measure } = laid;
    const tab = { x: box.x, y: box.y, width: Math.min(box.width, measure.width - metrics.nestedPadding), height: measure.headerHeight };
    const r = Math.min(8, tab.height / 2);
    const groupItems: SceneItem[] = [
        { type: 'rect', x: box.x, y: box.y, width: box.width, height: box.height, rx: 4, classes: ['sysml-frame-border'] },
        {
            type: 'path', classes: ['sysml-frame-tab'],
            d: `M${round(tab.x)},${round(tab.y)} H${round(tab.x + tab.width)} V${round(tab.y + tab.height - r)} A${r},${r} 0 0 1 ${round(tab.x + tab.width - r)},${round(tab.y + tab.height)} H${round(tab.x)} Z`,
        },
        ...linesAt(measure.header, tab, 'left', metrics.frameTabPaddingX),
    ];
    nodes.push({
        id: node.id, production: node.production, elementId: node.elementId, corner: 'rounded', dashed: false,
        box, header: node.header, parentId, compartments: [],
    });
    for (const child of laid.children) groupItems.push(nodeGroup(child, metrics, nodes, ports, node.id));
    return group(['sysml-node', 'sysml-framed-view', 'sysml-frame', 'sysml-frame--nested', ...node.classes], {
        'data-id': node.id,
        'data-production': node.production,
        ...(node.elementId ? { 'data-element': node.elementId } : {}),
    }, groupItems);
}

/**
 * Decomposition mark, bottom right inside a node whose own diagram shows more
 * (a "rake", as tools mark a call behaviour). Not part of the SysML v2
 * notation: drawn with class `sysml-decomposition-mark`, which a theme can hide.
 */
function rake(box: Box): ScenePath {
    // Fits in DECOMPOSITION_MARK_ROOM (measure.ts).
    const size = 10;
    const x = round(box.x + box.width - size - 7);
    const y = round(box.y + box.height - size - 6);
    const mid = x + size / 2;
    const bar = y + size * 0.45;
    return {
        type: 'path', classes: ['sysml-decomposition-mark'],
        d: `M${mid},${y} V${y + size} M${x},${y + size} V${bar} H${x + size} V${y + size}`,
    };
}

/**
 * The flag at the top left of a send action (a pentagon pointing right) or an
 * accept action (a notched flag), as the graphical BNF draws them (8.2.3.17).
 * Fits in ACTION_ICON_ROOM (measure.ts).
 */
function actionFlag(box: Box, icon: 'send' | 'accept'): ScenePath {
    const x = round(box.x + 9);
    const y = round(box.y + 7);
    const w = 10;
    const h = 8;
    const d = icon === 'send'
        ? `M${x},${y} H${x + w - 3} L${x + w},${y + h / 2} L${x + w - 3},${y + h} H${x} Z`
        : `M${x},${y} H${x + w} V${y + h} H${x} L${x + 3},${y + h / 2} Z`;
    return { type: 'path', d, classes: ['sysml-action-flag', `sysml-action-flag-${icon}`] };
}

/** Path of the name compartment area; follows the node's rounded top corners. */
function headerPath(box: Box, height: number, rx: number, hasBelow: boolean): string {
    const x = round(box.x);
    const y = round(box.y);
    const w = round(box.width);
    const h = round(Math.min(height, box.height));
    const r = Math.min(rx, h / 2, w / 2);
    if (!hasBelow) {
        return r > 0
            ? `M${x + r},${y} H${x + w - r} A${r},${r} 0 0 1 ${x + w},${y + r} V${y + h - r} A${r},${r} 0 0 1 ${x + w - r},${y + h} H${x + r} A${r},${r} 0 0 1 ${x},${y + h - r} V${y + r} A${r},${r} 0 0 1 ${x + r},${y} Z`
            : `M${x},${y} H${x + w} V${y + h} H${x} Z`;
    }
    return r > 0
        ? `M${x + r},${y} H${x + w - r} A${r},${r} 0 0 1 ${x + w},${y + r} V${y + h} H${x} V${y + r} A${r},${r} 0 0 1 ${x + r},${y} Z`
        : `M${x},${y} H${x + w} V${y + h} H${x} Z`;
}

// ---------------------------------------------------------------- ports

function portGroup(laid: LaidOutPort, nodeId: string, metrics: LayoutMetrics, ports: ScenePortInfo[]): SceneGroup {
    if (laid.ports.length) return portBarGroup(laid, nodeId, metrics, ports);
    const { port, box } = laid;
    const notation = CATALOGUE[port.production] as NodeNotation;
    const glyph: ScenePortInfo['glyph'] = port.direction ?? 'none';
    const pItems: SceneItem[] = [];
    if (notation.shape === 'proxy') {
        pItems.push({ type: 'circle', cx: round(box.x + box.width / 2), cy: round(box.y + box.height / 2), r: round(box.width / 2.5), classes: ['sysml-port-shape', 'sysml-proxy'] });
    } else {
        pItems.push({ type: 'rect', x: box.x, y: box.y, width: box.width, height: box.height, rx: 1.5, dash: port.dashed ? NODE_DASH : undefined, classes: ['sysml-port-shape'] });
        const d = portGlyph(box, laid.side, glyph);
        if (d) pItems.push({ type: 'path', d, classes: ['sysml-port-glyph'] });
    }
    if (laid.label) {
        const align = laid.side === 'left' ? (port.labelInside ? 'left' : 'right') : laid.side === 'right' ? (port.labelInside ? 'right' : 'left') : 'center';
        pItems.push(group(['sysml-port-label'], { 'data-label': `port:${port.id}` }, linesAt(laid.label.lines, laid.label.box, align, 0)));
    }
    ports.push({
        id: port.id, production: port.production, nodeId, side: laid.side, direction: port.direction, glyph,
        dashed: port.dashed, box, label: port.label.map(lineText).join(' '), labelBox: laid.label?.box,
    });
    return group(['sysml-port', `sysml-${port.production}`, ...port.classes], {
        'data-id': port.id, 'data-production': port.production, 'data-direction': port.direction ?? 'none',
        ...(port.elementId ? { 'data-element': port.elementId } : {}),
    }, pItems);
}

/**
 * A port with nested ports (Table 9 "Part with Ports"): a bar across the
 * boundary with its name written along it, the nested ports on its outer edge.
 */
function portBarGroup(laid: LaidOutPort, nodeId: string, metrics: LayoutMetrics, ports: ScenePortInfo[]): SceneGroup {
    const { port, box } = laid;
    const items: SceneItem[] = [
        { type: 'rect', x: box.x, y: box.y, width: box.width, height: box.height, rx: 2, dash: port.dashed ? NODE_DASH : undefined, classes: ['sysml-port-shape', 'sysml-port-bar'] },
    ];
    const label = laid.label?.lines[0];
    if (label) {
        const vertical = laid.side === 'left' || laid.side === 'right';
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        // The baseline sits a little past the centre line, so the text is centred across the bar.
        const shiftAcross = label.height * 0.3;
        items.push({
            ...text(vertical ? cx + shiftAcross : cx, vertical ? cy : cy + shiftAcross, 'middle', label.line),
            ...(vertical ? { rotate: -90 } : {}),
        });
    }
    for (const nested of laid.ports) items.push(portGroup(nested, nodeId, metrics, ports));
    ports.push({
        id: port.id, production: port.production, nodeId, side: laid.side, direction: port.direction, glyph: 'none',
        dashed: port.dashed, box, label: port.label.map(lineText).join(' '), labelBox: box,
    });
    return group(['sysml-port', 'sysml-port-group', `sysml-${port.production}`, ...port.classes], {
        'data-id': port.id, 'data-production': port.production, 'data-direction': port.direction ?? 'none',
        ...(port.elementId ? { 'data-element': port.elementId } : {}),
    }, items);
}

/**
 * Direction glyph inside a port (pdh/pdv): an arrow pointing into the node for
 * `in`, out of it for `out`, both ways for `inout`.
 */
function portGlyph(box: Box, side: string, glyph: ScenePortInfo['glyph']): string | undefined {
    if (glyph === 'none') return undefined;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const s = box.width * 0.3;
    const horizontal = side === 'left' || side === 'right';
    // Unit vector pointing into the node.
    const inward = side === 'left' ? [1, 0] : side === 'right' ? [-1, 0] : side === 'top' ? [0, 1] : [0, -1];
    const dir = glyph === 'out' ? [-inward[0], -inward[1]] : inward;
    const tipA = [cx + dir[0] * s, cy + dir[1] * s];
    const tailA = [cx - dir[0] * s, cy - dir[1] * s];
    const head = (tip: number[], d: number[]): string => {
        const back = [tip[0] - d[0] * s * 0.7, tip[1] - d[1] * s * 0.7];
        const n = [-d[1] * s * 0.6, d[0] * s * 0.6];
        return `M${round(back[0] + n[0])},${round(back[1] + n[1])} L${round(tip[0])},${round(tip[1])} L${round(back[0] - n[0])},${round(back[1] - n[1])}`;
    };
    const shaft = `M${round(tailA[0])},${round(tailA[1])} L${round(tipA[0])},${round(tipA[1])}`;
    if (glyph === 'inout') return `${shaft} ${head(tipA, dir)} ${head(tailA, [-dir[0], -dir[1]])}`;
    void horizontal;
    return `${shaft} ${head(tipA, dir)}`;
}

// ---------------------------------------------------------------- edges

interface MarkerGeometry {
    /** Distance from the tip where the line should stop. */
    readonly trim: number;
    readonly items: SceneItem[];
}

const TRI_L = 12;
const TRI_W = 12;

function edgeGroup(laid: LaidOutEdge, metrics: LayoutMetrics, edges: SceneEdgeInfo[], drawnMarkers: Set<string>): SceneGroup {
    const { edge } = laid;
    const notation = CATALOGUE[edge.production] as EdgeNotation;
    let points = [...laid.points];
    const eItems: SceneItem[] = [];
    let source: MarkerGeometry | undefined;
    let target: MarkerGeometry | undefined;
    if (points.length >= 2) {
        source = marker(notation.sourceMarker, points[0], points[1]);
        target = marker(notation.targetMarker, points[points.length - 1], points[points.length - 2]);
        points = trimRoute(points, source.trim, target.trim);
    }
    const dash = notation.line === 'dashed' ? EDGE_DASH : undefined;
    eItems.push({ type: 'path', d: routePath(points, laid.jumps, metrics.lineJumpRadius), dash, classes: ['sysml-edge-line'] });
    // Edges that meet at a shared end (merged specializations) draw its marker once.
    const once = (geometry: MarkerGeometry | undefined, kind: MarkerKind, tip: Point | undefined): void => {
        if (!geometry || !tip) return;
        const key = `${kind}@${Math.round(tip.x)},${Math.round(tip.y)}`;
        if (kind !== 'none' && drawnMarkers.has(key)) return;
        drawnMarkers.add(key);
        eItems.push(...geometry.items);
    };
    once(source, notation.sourceMarker, laid.points[0]);
    once(target, notation.targetMarker, laid.points[laid.points.length - 1]);
    (edge.flows ?? []).forEach((flow, i, all) => eItems.push(...flowGlyph(laid.points, (i + 1) / (all.length + 1), flow.forward)));
    laid.labels.forEach((label, i) => {
        eItems.push(group(['sysml-edge-label', `sysml-edge-label--${label.label.placement}`], { 'data-label': `edge:${edge.id}:${i}` }, linesAt(label.lines, label.box, 'center', 0)));
    });
    edges.push({
        id: edge.id, production: edge.production, source: edge.source, target: edge.target, line: notation.line,
        sourceMarker: notation.sourceMarker, targetMarker: notation.targetMarker, points: laid.points,
        labels: laid.labels.map(l => l.label.lines.map(lineText).join(' ')), jumps: laid.jumps.length,
    });
    return group(['sysml-edge', `sysml-edge--${edge.production}`, ...edge.classes], {
        'data-id': edge.id, 'data-production': edge.production, 'data-source': edge.source, 'data-target': edge.target,
        ...(edge.elementId ? { 'data-element': edge.elementId } : {}),
    }, eItems);
}

/**
 * A flow node glyph on a connection (8.2.3.16 flow-on-connection, flow-node-r/-l):
 * a filled arrowhead on the line, a `fraction` of its length along, pointing
 * source → target when `forward`.
 */
function flowGlyph(points: readonly Point[], fraction: number, forward: boolean): SceneItem[] {
    if (points.length < 2) return [];
    const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
    let along = lengths.reduce((a, b) => a + b, 0) * fraction;
    let i = 0;
    while (i < lengths.length - 1 && along > lengths[i]) along -= lengths[i++];
    const a = points[i];
    const b = points[i + 1];
    const t = lengths[i] ? along / lengths[i] : 0;
    const u = lengths[i] ? { x: (b.x - a.x) / lengths[i], y: (b.y - a.y) / lengths[i] } : { x: 1, y: 0 };
    const dir = forward ? 1 : -1;
    const mid = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    const tip = { x: mid.x + dir * u.x * TRI_L / 2, y: mid.y + dir * u.y * TRI_L / 2 };
    const from = { x: tip.x - dir * u.x, y: tip.y - dir * u.y };
    return marker('arrow-filled', tip, from).items.map(item => ({ ...item, classes: [...item.classes, 'sysml-flow-glyph'] }));
}

/**
 * End adornment at `tip`, for a line arriving from `from`. Shapes follow the
 * BNF reference images (8.2.3.6, 8.2.3.13, 8.2.3.16-18).
 */
export function marker(kind: MarkerKind, tip: Point, from: Point): MarkerGeometry {
    const length = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
    const u = { x: (tip.x - from.x) / length, y: (tip.y - from.y) / length };
    const n = { x: -u.y, y: u.x };
    // Local (a, b): a = distance back from the tip along the line, b = offset along the normal.
    const at = (a: number, b: number): string => `${round(tip.x - a * u.x + b * n.x)},${round(tip.y - a * u.y + b * n.y)}`;
    const pt = (a: number, b: number): { x: number; y: number } => ({ x: round(tip.x - a * u.x + b * n.x), y: round(tip.y - a * u.y + b * n.y) });
    const cls = (fill: 'hollow' | 'filled' | 'open'): string[] => ['sysml-marker', `sysml-marker--${kind}`, `sysml-marker--${fill}`];
    const triangle = (): ScenePath => ({ type: 'path', d: `M${at(0, 0)} L${at(TRI_L, -TRI_W / 2)} L${at(TRI_L, TRI_W / 2)} Z`, classes: cls('hollow') });
    const dot = (a: number, b: number): SceneCircle => ({ type: 'circle', cx: pt(a, b).x, cy: pt(a, b).y, r: 1.6, classes: ['sysml-marker-dot', 'sysml-marker--filled'] });
    switch (kind) {
        case 'none':
            return { trim: 0, items: [] };
        case 'triangle-hollow':
            return { trim: TRI_L, items: [triangle()] };
        case 'triangle-hollow-dots2':
            return { trim: TRI_L, items: [triangle(), dot(TRI_L + 4, -3.5), dot(TRI_L + 4, 3.5)] };
        case 'triangle-hollow-dots4':
            return { trim: TRI_L, items: [triangle(), dot(TRI_L + 3.5, -3.5), dot(TRI_L + 3.5, 3.5), dot(TRI_L + 8, -3.5), dot(TRI_L + 8, 3.5)] };
        case 'triangle-hollow-bar':
            return { trim: TRI_L, items: [triangle(), { type: 'path', d: `M${at(TRI_L + 4, -TRI_W / 2)} L${at(TRI_L + 4, TRI_W / 2)}`, classes: cls('open') }] };
        case 'diamond-filled':
        case 'diamond-hollow': {
            const d = `M${at(0, 0)} L${at(8, -4.5)} L${at(16, 0)} L${at(8, 4.5)} Z`;
            return { trim: 16, items: [{ type: 'path', d, classes: cls(kind === 'diamond-filled' ? 'filled' : 'hollow') }] };
        }
        case 'arrow-open':
            return { trim: 0, items: [{ type: 'path', d: `M${at(10, -5)} L${at(0, 0)} L${at(10, 5)}`, classes: cls('open') }] };
        case 'arrow-filled':
            return { trim: 10, items: [{ type: 'path', d: `M${at(0, 0)} L${at(10, -4)} L${at(10, 4)} Z`, classes: cls('filled') }] };
    }
}

/** Shorten the first and last segments so lines end at a marker's base. */
function trimRoute(points: Point[], start: number, end: number): Point[] {
    const result = [...points];
    const move = (p: Point, toward: Point, distance: number): Point => {
        const length = Math.hypot(toward.x - p.x, toward.y - p.y);
        if (length <= distance || distance <= 0) return p;
        return { x: p.x + (toward.x - p.x) * distance / length, y: p.y + (toward.y - p.y) * distance / length };
    };
    if (result.length >= 2) {
        result[0] = move(result[0], result[1], start);
        const last = result.length - 1;
        result[last] = move(result[last], result[last - 1], end);
    }
    return result;
}

function round(n: number): number {
    return Math.round(n * 100) / 100;
}

/** CSS class for a production, exported for the renderer and tests. */
export function productionClass(production: Production): string {
    return `sysml-${slug(production)}`;
}
