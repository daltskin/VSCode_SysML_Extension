/**
 * Fine-tuning a diagram by hand in the webview: selecting nodes (Shift: more
 * than one; Shift+drag on the background: a rectangle), dragging them,
 * resizing a node by its handles, sliding a port along its node's border or
 * onto another side, dragging labels, and dragging the segments of an edge.
 * Every gesture ends in one layout edit (layout/layoutEdits.ts), which the
 * panel saves to the view's layout file; nothing here changes the model.
 *
 * Handles, outlines and wide hit lines for edges are drawn in an overlay
 * that is not part of the diagram (and left out of exports).
 */

import {
    alignBoxes, distributeBoxes, type Alignment, dragSegment, HANDLES, isResizable, minimumSize, portBox, portPlacementAt, resizeBox, type Handle,
} from '../layout/editing';
import type { Box, LaidOutDiagram, LaidOutEdge, LaidOutNode, LaidOutPort, Point } from '../layout/layout';
import type { LayoutEdit } from '../layout/layoutEdits';
import { isMovable } from '../layout/positions';
import type { ArrangeAction } from '../protocol';
import type { PortSide } from '../views/graph';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Pointer travel, in screen pixels, before a press becomes a drag. */
const DRAG_THRESHOLD = 4;

export interface EditorHost {
    svg(): SVGSVGElement | null;
    layout(): LaidOutDiagram | undefined;
    /** Whether the view's layout can be saved. */
    editable(): boolean;
    grid(): number;
    /** Save an edit and draw the view with it. */
    commit(edit: LayoutEdit): void;
    /** The selection changed: how many nodes and which. */
    selectionChanged(nodeIds: readonly string[]): void;
}

interface NodeEntry { readonly node: LaidOutNode; readonly parent?: LaidOutNode }
interface PortEntry { readonly port: LaidOutPort; readonly owner: LaidOutNode; readonly nested: boolean }

type Gesture =
    | { kind: 'move'; nodeId: string; additive: boolean; primary: Box; ids: string[]; groups: SVGGElement[]; delta?: Point }
    | { kind: 'resize'; id: string; handle: Handle; box: Box; min: { width: number; height: number }; preview?: Box }
    | { kind: 'port'; id: string; entry: PortEntry; group: SVGGElement; placement?: { side: PortSide; offset: number } }
    | { kind: 'label'; key: string; box: Box; group: SVGGElement; at?: Point }
    | { kind: 'segment'; edge: LaidOutEdge; index: number; route?: Point[] }
    | { kind: 'marquee'; additive: boolean; rect?: Box };

export class DiagramEditor {
    private nodes = new Map<string, NodeEntry>();
    private ports = new Map<string, PortEntry>();
    private edges = new Map<string, LaidOutEdge>();
    private selected = new Set<string>();
    private selectedEdge: string | undefined;
    private gesture: (Gesture & { pointerId: number; start: Point; client: Point; moving: boolean }) | undefined;
    private suppressClick = false;

    constructor(private readonly stage: HTMLElement, private readonly host: EditorHost) {
        stage.addEventListener('pointerdown', event => this.onPointerDown(event));
        stage.addEventListener('pointermove', event => this.onPointerMove(event));
        stage.addEventListener('pointerup', event => this.onPointerUp(event));
        stage.addEventListener('pointercancel', event => this.onPointerUp(event, true));
    }

    get selectedNodes(): string[] {
        return [...this.selected];
    }

    /** After a render: index the new layout, keep what is still selected, redraw the overlay. */
    refresh(): void {
        const layout = this.host.layout();
        this.nodes.clear();
        this.ports.clear();
        this.edges.clear();
        if (layout) {
            const visit = (node: LaidOutNode, parent?: LaidOutNode): void => {
                this.nodes.set(node.node.id, { node, parent });
                for (const port of node.ports) {
                    this.ports.set(port.port.id, { port, owner: node, nested: false });
                    for (const nested of port.ports) this.ports.set(nested.port.id, { port: nested, owner: node, nested: true });
                }
                node.children.forEach(child => visit(child, node));
            };
            layout.nodes.forEach(node => visit(node));
            for (const edge of layout.edges) this.edges.set(edge.edge.id, edge);
        }
        for (const id of [...this.selected]) if (!this.nodes.has(id)) this.selected.delete(id);
        if (this.selectedEdge && !this.edges.has(this.selectedEdge)) this.selectedEdge = undefined;
        this.addHitLines();
        this.drawOverlay();
        this.host.selectionChanged(this.selectedNodes);
    }

    /** A click was the end of a drag: the panel ignores it. */
    consumeClick(): boolean {
        const suppressed = this.suppressClick;
        this.suppressClick = false;
        return suppressed;
    }

    /** Select what was clicked: a node, an edge, or nothing; with Shift, add or remove a node. */
    clickAt(target: EventTarget | null, additive: boolean): void {
        const element = target as Element | null;
        const nodeId = element?.closest?.('g.sysml-node[data-id]')?.getAttribute('data-id') ?? undefined;
        const port = element?.closest?.('g.sysml-port[data-id]');
        const edgeId = element?.closest?.('g.sysml-edge[data-id]')?.getAttribute('data-id') ?? undefined;
        if (additive) {
            if (nodeId && !port) {
                if (this.selected.has(nodeId)) this.selected.delete(nodeId);
                else this.selected.add(nodeId);
                this.selectedEdge = undefined;
            }
        } else {
            this.selected.clear();
            this.selectedEdge = undefined;
            if (edgeId) this.selectedEdge = edgeId;
            else if (nodeId && !port) this.selected.add(nodeId);
        }
        this.drawOverlay();
        this.host.selectionChanged(this.selectedNodes);
    }

    clear(): void {
        if (!this.selected.size && !this.selectedEdge) return;
        this.selected.clear();
        this.selectedEdge = undefined;
        this.drawOverlay();
        this.host.selectionChanged([]);
    }

    selectAll(): void {
        const layout = this.host.layout();
        if (!layout) return;
        this.selected = new Set(layout.nodes.map(node => node.node.id));
        this.selectedEdge = undefined;
        this.drawOverlay();
        this.host.selectionChanged(this.selectedNodes);
    }

    /** Move the selected nodes by the grid (or a pixel): arrow keys. */
    nudge(dx: number, dy: number): void {
        const ids = this.movableSelection();
        if (!ids.length || !this.host.editable()) return;
        this.host.commit({ kind: 'move', moves: Object.fromEntries(ids.map(id => [id, { x: dx, y: dy }])) });
    }

    /** Line up, space out or size alike the selected nodes, relative to the first selected. */
    arrange(action: ArrangeAction): void {
        if (!this.host.editable()) return;
        const ids = this.movableSelection();
        if (ids.length < 2) return;
        const boxes = ids.map(id => this.nodes.get(id)?.node.box).filter((b): b is Box => !!b);
        if (action.startsWith('same')) {
            const ref = boxes[0];
            const resizable = ids.filter(id => {
                const entry = this.nodes.get(id);
                return entry && isResizable(entry.node, entry.parent);
            });
            const sized = Object.fromEntries(resizable.map(id => {
                const box = this.nodes.get(id)?.node.box ?? ref;
                return [id, {
                    ...box,
                    width: action === 'sameHeight' ? box.width : ref.width,
                    height: action === 'sameWidth' ? box.height : ref.height,
                }];
            }));
            this.host.commit({ kind: 'resize', boxes: sized });
            return;
        }
        const alignments: Partial<Record<ArrangeAction, Alignment>> = {
            alignLeft: 'left', alignCenter: 'center', alignRight: 'right', alignTop: 'top', alignMiddle: 'middle', alignBottom: 'bottom',
        };
        const alignment = alignments[action];
        const moves = action === 'distributeHorizontally' ? distributeBoxes(boxes, 'horizontal')
            : action === 'distributeVertically' ? distributeBoxes(boxes, 'vertical')
                : alignment ? alignBoxes(boxes, alignment) : [];
        this.host.commit({ kind: 'move', moves: Object.fromEntries(ids.map((id, i) => [id, moves[i]]).filter(([, m]) => (m as Point).x || (m as Point).y)) });
    }

    // ------------------------------------------------------------ gestures

    private point(event: PointerEvent): Point {
        const svg = this.host.svg();
        const matrix = svg?.getScreenCTM();
        if (!svg || !matrix) return { x: 0, y: 0 };
        const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        return { x: p.x, y: p.y };
    }

    private snap(value: number, alt: boolean): number {
        const grid = alt ? 0 : this.host.grid();
        return grid > 0 ? Math.round(value / grid) * grid : Math.round(value);
    }

    private onPointerDown(event: PointerEvent): void {
        // A drag whose pressed element was redrawn ends without a click: its suppression must not swallow this one.
        this.suppressClick = false;
        if (event.button !== 0 || !this.host.layout()) return;
        const target = event.target as Element | null;
        const gesture = this.editable() ? this.gestureAt(target, event) : undefined;
        if (!gesture) return;
        event.stopPropagation();
        this.gesture = { ...gesture, pointerId: event.pointerId, start: this.point(event), client: { x: event.clientX, y: event.clientY }, moving: false };
    }

    private editable(): boolean {
        return this.host.editable();
    }

    private gestureAt(target: Element | null, event: PointerEvent): Gesture | undefined {
        const handle = target?.closest?.('[data-handle]')?.getAttribute('data-handle') as Handle | null;
        const id = [...this.selected][0];
        if (handle && id) {
            const entry = this.nodes.get(id);
            if (entry) return { kind: 'resize', id, handle, box: entry.node.box, min: minimumSize(entry.node) };
        }
        const segment = target?.closest?.('[data-segment]')?.getAttribute('data-segment');
        if (segment !== null && segment !== undefined && this.selectedEdge) {
            const edge = this.edges.get(this.selectedEdge);
            if (edge) return { kind: 'segment', edge, index: Number(segment) };
        }
        const labelGroup = target?.closest?.('[data-label]') as SVGGElement | null;
        const key = labelGroup?.getAttribute('data-label');
        if (labelGroup && key) {
            const box = this.labelBox(key);
            if (box) return { kind: 'label', key, box, group: labelGroup };
        }
        const portGroup = target?.closest?.('g.sysml-port[data-id]') as SVGGElement | null;
        if (portGroup) {
            const entry = this.ports.get(portGroup.getAttribute('data-id') ?? '');
            if (entry && !entry.nested) return { kind: 'port', id: entry.port.port.id, entry, group: portGroup };
            return undefined;
        }
        const nodeGroup = target?.closest?.('g.sysml-node[data-id]') as SVGGElement | null;
        if (nodeGroup) {
            const nodeId = nodeGroup.getAttribute('data-id') ?? '';
            const entry = this.nodes.get(nodeId);
            if (!entry || !isMovable(entry.node, entry.parent)) return undefined;
            // The selection changes only once the press becomes a drag (a click selects on its own).
            return { kind: 'move', nodeId, additive: event.shiftKey, primary: entry.node.box, ids: [], groups: [] };
        }
        if (event.shiftKey && !target?.closest?.('g.sysml-edge')) return { kind: 'marquee', additive: true };
        return undefined;
    }

    /** Selected nodes that can be dragged, without those inside another selected node (they move with it). */
    private movableSelection(): string[] {
        const ids = [...this.selected].filter(id => {
            const entry = this.nodes.get(id);
            return entry && isMovable(entry.node, entry.parent);
        });
        const inside = (id: string): boolean => {
            for (let parent = this.nodes.get(id)?.parent; parent; parent = this.nodes.get(parent.node.id)?.parent) {
                if (this.selected.has(parent.node.id)) return true;
            }
            return false;
        };
        return ids.filter(id => !inside(id));
    }

    private labelBox(key: string): Box | undefined {
        const edge = /^edge:(.*):(\d+)$/.exec(key);
        if (edge) return this.edges.get(edge[1])?.labels[Number(edge[2])]?.box;
        if (key.startsWith('port:')) return this.ports.get(key.slice('port:'.length))?.port.label?.box;
        if (key.startsWith('node:')) return this.nodes.get(key.slice('node:'.length))?.node.label?.box;
        return undefined;
    }

    private onPointerMove(event: PointerEvent): void {
        const g = this.gesture;
        if (!g || event.pointerId !== g.pointerId) return;
        if (!g.moving) {
            if (Math.hypot(event.clientX - g.client.x, event.clientY - g.client.y) < DRAG_THRESHOLD) return;
            g.moving = true;
            this.stage.setPointerCapture(event.pointerId);
            this.host.svg()?.classList.add('sysml-drag-active');
        }
        const p = this.point(event);
        const dx = p.x - g.start.x;
        const dy = p.y - g.start.y;
        switch (g.kind) {
            case 'move': {
                if (!g.ids.length) {
                    // Dragging a node not selected selects it (Shift: adds it); a selected one drags the selection.
                    if (!this.selected.has(g.nodeId)) {
                        if (!g.additive) this.selected.clear();
                        this.selected.add(g.nodeId);
                        this.selectedEdge = undefined;
                        this.host.selectionChanged(this.selectedNodes);
                    }
                    g.ids = this.movableSelection();
                    g.groups = g.ids.map(id => this.stage.querySelector<SVGGElement>(`g.sysml-node[data-id="${CSS.escape(id)}"]`)).filter((e): e is SVGGElement => !!e);
                }
                const mx = this.snap(g.primary.x + dx, event.altKey) - g.primary.x;
                const my = this.snap(g.primary.y + dy, event.altKey) - g.primary.y;
                g.delta = { x: mx, y: my };
                for (const group of g.groups) {
                    group.setAttribute('transform', `translate(${mx} ${my})`);
                    group.classList.add('sysml-dragging');
                }
                this.drawOverlay({ x: mx, y: my });
                break;
            }
            case 'resize':
                g.preview = resizeBox(g.box, g.handle, dx, dy, g.min, event.altKey ? 0 : this.host.grid());
                this.drawOverlay(undefined, { [g.id]: g.preview });
                break;
            case 'port': {
                const { port, owner } = g.entry;
                const size = Math.max(port.box.width, port.box.height);
                if (port.ports.length) {
                    // A port with nested ports slides along its side.
                    const vertical = port.side === 'left' || port.side === 'right';
                    const centre = (vertical ? port.box.y + port.box.height / 2 - owner.box.y : port.box.x + port.box.width / 2 - owner.box.x) + (vertical ? dy : dx);
                    g.placement = { side: port.side, offset: Math.round(centre) };
                    g.group.setAttribute('transform', vertical ? `translate(0 ${Math.round(dy)})` : `translate(${Math.round(dx)} 0)`);
                } else {
                    g.placement = portPlacementAt(owner.box, p, size, event.altKey ? 0 : this.host.grid());
                    const box = portBox(owner.box, g.placement.side, g.placement.offset, port.box.width, port.box.height);
                    g.group.setAttribute('transform', `translate(${box.x - port.box.x} ${box.y - port.box.y})`);
                }
                g.group.classList.add('sysml-dragging');
                break;
            }
            case 'label':
                g.at = { x: Math.round(g.box.x + dx), y: Math.round(g.box.y + dy) };
                g.group.setAttribute('transform', `translate(${g.at.x - g.box.x} ${g.at.y - g.box.y})`);
                g.group.classList.add('sysml-dragging');
                break;
            case 'segment': {
                const a = g.edge.points[g.index];
                const b = g.edge.points[g.index + 1];
                const horizontalSegment = Math.abs(a.y - b.y) < 0.5;
                const offset = horizontalSegment ? this.snap(a.y + dy, event.altKey) - a.y : this.snap(a.x + dx, event.altKey) - a.x;
                g.route = dragSegment(g.edge.points, g.index, offset);
                this.drawOverlay(undefined, undefined, g.route);
                break;
            }
            case 'marquee':
                g.rect = { x: Math.min(g.start.x, p.x), y: Math.min(g.start.y, p.y), width: Math.abs(dx), height: Math.abs(dy) };
                this.drawOverlay(undefined, undefined, undefined, g.rect);
                break;
        }
    }

    private onPointerUp(event: PointerEvent, cancelled = false): void {
        const g = this.gesture;
        if (!g || event.pointerId !== g.pointerId) return;
        this.gesture = undefined;
        if (this.stage.hasPointerCapture(event.pointerId)) this.stage.releasePointerCapture(event.pointerId);
        this.host.svg()?.classList.remove('sysml-drag-active');
        if (!g.moving) return;
        this.suppressClick = true;
        const edit = cancelled ? undefined : this.editOf(g);
        if (g.kind === 'marquee') {
            const rect = g.rect;
            if (rect && !cancelled) {
                for (const [id, entry] of this.nodes) {
                    const b = entry.node.box;
                    if (b.x >= rect.x && b.y >= rect.y && b.x + b.width <= rect.x + rect.width && b.y + b.height <= rect.y + rect.height) this.selected.add(id);
                }
                this.selectedEdge = undefined;
            }
            this.drawOverlay();
            this.host.selectionChanged(this.selectedNodes);
            return;
        }
        if (edit) {
            this.host.commit(edit);
            return;
        }
        // Nothing changed: undo the preview.
        for (const element of this.stage.querySelectorAll('[transform].sysml-dragging')) element.removeAttribute('transform');
        for (const element of this.stage.querySelectorAll('.sysml-dragging')) element.classList.remove('sysml-dragging');
        this.drawOverlay();
    }

    private editOf(g: Gesture): LayoutEdit | undefined {
        switch (g.kind) {
            case 'move': {
                const delta = g.delta;
                if (!delta || (!delta.x && !delta.y)) return undefined;
                return { kind: 'move', moves: Object.fromEntries(g.ids.map(id => [id, delta])) };
            }
            case 'resize':
                return g.preview ? { kind: 'resize', boxes: { [g.id]: g.preview } } : undefined;
            case 'port':
                return g.placement ? { kind: 'port', portId: g.id, side: g.placement.side, offset: g.placement.offset } : undefined;
            case 'label':
                return g.at && (g.at.x !== Math.round(g.box.x) || g.at.y !== Math.round(g.box.y)) ? { kind: 'label', key: g.key, at: g.at } : undefined;
            case 'segment':
                return g.route ? { kind: 'route', edgeId: g.edge.edge.id, points: g.route } : undefined;
            default:
                return undefined;
        }
    }

    // ------------------------------------------------------------ overlay

    /** Wide transparent lines over the edges, so a thin line is easy to click. */
    private addHitLines(): void {
        const svg = this.host.svg();
        if (!svg) return;
        for (const group of svg.querySelectorAll<SVGGElement>('g.sysml-edge[data-id]')) {
            if (group.querySelector('.sysml-edit-hit')) continue;
            const line = group.querySelector('.sysml-edge-line');
            if (!line) continue;
            const hit = document.createElementNS(SVG_NS, 'path');
            hit.setAttribute('d', line.getAttribute('d') ?? '');
            hit.setAttribute('class', 'sysml-edit-hit');
            group.insertBefore(hit, group.firstChild);
        }
    }

    private drawOverlay(moving?: Point, resizing?: Record<string, Box>, route?: Point[], marquee?: Box): void {
        const svg = this.host.svg();
        if (!svg) return;
        svg.querySelector(':scope > g.sysml-edit-overlay')?.remove();
        const overlay = document.createElementNS(SVG_NS, 'g');
        overlay.setAttribute('class', 'sysml-edit-overlay');
        const rect = (b: Box, cls: string, attrs: Record<string, string> = {}): SVGRectElement => {
            const r = document.createElementNS(SVG_NS, 'rect');
            r.setAttribute('x', String(b.x));
            r.setAttribute('y', String(b.y));
            r.setAttribute('width', String(Math.max(0, b.width)));
            r.setAttribute('height', String(Math.max(0, b.height)));
            r.setAttribute('class', cls);
            for (const [k, v] of Object.entries(attrs)) r.setAttribute(k, v);
            overlay.append(r);
            return r;
        };
        const editable = this.editable();
        for (const id of this.selected) {
            const entry = this.nodes.get(id);
            if (!entry) continue;
            const d = moving && this.movableSelection().includes(id) ? moving : { x: 0, y: 0 };
            const box = resizing?.[id] ?? { ...entry.node.box, x: entry.node.box.x + d.x, y: entry.node.box.y + d.y };
            rect({ x: box.x - 3, y: box.y - 3, width: box.width + 6, height: box.height + 6 }, 'sysml-edit-outline');
            if (editable && this.selected.size === 1 && !moving && isResizable(entry.node, entry.parent)) {
                for (const handle of HANDLES) {
                    const hx = handle.includes('w') ? box.x : handle.includes('e') ? box.x + box.width : box.x + box.width / 2;
                    const hy = handle.includes('n') ? box.y : handle.includes('s') ? box.y + box.height : box.y + box.height / 2;
                    rect({ x: hx - 4, y: hy - 4, width: 8, height: 8 }, `sysml-edit-handle sysml-edit-handle--${handle}`, { 'data-handle': handle });
                }
            }
        }
        const edge = this.selectedEdge ? this.edges.get(this.selectedEdge) : undefined;
        if (edge) {
            const points = route ?? edge.points;
            const path = document.createElementNS(SVG_NS, 'path');
            path.setAttribute('d', points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' '));
            path.setAttribute('class', route ? 'sysml-edit-route sysml-edit-route--preview' : 'sysml-edit-route');
            overlay.append(path);
            if (editable && !edge.edge.targetGroup && !route) {
                for (let i = 0; i < points.length - 1; i++) {
                    const a = points[i];
                    const b = points[i + 1];
                    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < 10) continue;
                    const horizontalSegment = Math.abs(a.y - b.y) < 0.5;
                    rect({ x: (a.x + b.x) / 2 - 4.5, y: (a.y + b.y) / 2 - 4.5, width: 9, height: 9 },
                        `sysml-edit-grip sysml-edit-grip--${horizontalSegment ? 'horizontal' : 'vertical'}`, { 'data-segment': String(i) });
                }
            }
        }
        if (marquee) rect(marquee, 'sysml-edit-marquee');
        svg.append(overlay);
    }
}
