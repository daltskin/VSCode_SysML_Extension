/**
 * Webview side of a document-style diagram panel: applies the stylesheets,
 * measures text with the resulting fonts, lays out and renders the graph the
 * extension host sends, and handles pan/zoom, selection, navigation and export.
 */

import type { ElkLike, LaidOutDiagram, LaidOutNode } from '../layout/layout';
import { isMovable, snapshotPositions, type ViewPositions } from '../layout/positions';
import { metricsFromProperties } from '../layout/metrics';
import { renderDiagram } from '../pipeline';
import type { HostMessage, WebviewMessage } from '../protocol';
import type { DiagramGraph, GraphNode, NodeNavigation } from '../views/graph';
import { CanvasMeasurer } from './canvasMeasurer.browser';

declare const acquireVsCodeApi: () => {
    postMessage(message: WebviewMessage): void;
    getState(): unknown;
    setState(state: unknown): void;
};
declare const ELK: new () => ElkLike;

interface ViewState { x: number; y: number; k: number }

const vscode = acquireVsCodeApi();
const elk = new ELK();
const viewport = document.getElementById('viewport') as HTMLDivElement;
const stage = document.getElementById('stage') as HTMLDivElement;
const status = document.getElementById('status') as HTMLSpanElement;
const probe = document.getElementById('probe') as unknown as SVGSVGElement;
const styleElements = [...document.querySelectorAll<HTMLStyleElement>('style[data-sysml]')];

let view: ViewState = (vscode.getState() as ViewState | undefined) ?? { x: 0, y: 0, k: 1 };
let css: readonly string[] = [];
let themeClass = 'sysml-theme-document';
interface Current {
    graph: DiagramGraph;
    lineJumps: boolean;
    snapGrid: number;
    positions?: ViewPositions;
    movable: boolean;
}
let current: Current | undefined;
/** The last layout drawn: positions of every node, for saving after a drag. */
let laidOut: LaidOutDiagram | undefined;
let selectedId: string | undefined;
let renderToken = 0;

function post(message: WebviewMessage): void {
    vscode.postMessage(message);
}

function applyView(): void {
    stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
    vscode.setState(view);
}

function svgElement(): SVGSVGElement | null {
    return stage.querySelector('svg.sysml-diagram');
}

function fit(): void {
    const svg = svgElement();
    if (!svg) return;
    const width = svg.width.baseVal.value;
    const height = svg.height.baseVal.value;
    const k = Math.min(1.5, Math.max(0.1, Math.min((viewport.clientWidth - 32) / width, (viewport.clientHeight - 32) / height)));
    view = { k, x: (viewport.clientWidth - width * k) / 2, y: Math.max(16, (viewport.clientHeight - height * k) / 2) };
    applyView();
}

async function render(next: Current, preserveView: boolean): Promise<void> {
    const token = ++renderToken;
    rendering = true;
    current = next;
    const { graph, lineJumps, positions } = next;
    probe.setAttribute('class', `sysml-diagram ${themeClass}`);
    const computed = getComputedStyle(probe);
    const metrics = metricsFromProperties(property => computed.getPropertyValue(property));
    try {
        const result = await renderDiagram(graph, {
            elk, measurer: new CanvasMeasurer(probe), metrics, lineJumps, positions, svg: { classes: [themeClass] },
        });
        if (token !== renderToken) return;
        const firstRender = !svgElement();
        stage.innerHTML = result.svg;
        laidOut = result.layout;
        markMovable(next);
        if (selectedId) select(selectedId, false);
        if (firstRender || !preserveView) fit(); else applyView();
        rendering = false;
        if (pendingReveal) revealNow(pendingReveal);
        pendingReveal = undefined;
        status.textContent = '';
        post({ type: 'rendered', nodes: result.scene.nodes.length, edges: result.scene.edges.length, width: result.scene.width, height: result.scene.height });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (token === renderToken) rendering = false;
        status.textContent = `Layout failed: ${message}`;
        post({ type: 'error', message });
    }
}

function select(elementId: string | undefined, scroll: boolean): void {
    selectedId = elementId;
    for (const element of stage.querySelectorAll('.sysml-selected')) element.classList.remove('sysml-selected');
    if (!elementId) return;
    const matches = [...stage.querySelectorAll<SVGGElement>('[data-element]')]
        .filter(element => element.getAttribute('data-element') === elementId);
    for (const element of matches) element.classList.add('sysml-selected');
    if (scroll && matches[0]) {
        const box = matches[0].getBoundingClientRect();
        const area = viewport.getBoundingClientRect();
        if (box.left < area.left || box.right > area.right || box.top < area.top || box.bottom > area.bottom) {
            view.x += area.left + area.width / 2 - (box.left + box.width / 2);
            view.y += area.top + area.height / 2 - (box.top + box.height / 2);
            applyView();
        }
    }
}

let pendingReveal: readonly string[] | undefined;
/** A render is being laid out: a reveal waits for it, as it may be of an element not drawn yet. */
let rendering = false;

function revealNow(elementIds: readonly string[]): boolean {
    const shown = elementIds.find(id => stage.querySelector(`[data-element="${CSS.escape(id)}"]`));
    if (shown) select(shown, true);
    return !!shown;
}

/** The owners of the view's element, each a link to its own diagram (Ctrl/Cmd: a new tab). */
function showBreadcrumb(crumbs: readonly { label: string; viewId?: string }[]): void {
    const bar = document.getElementById('breadcrumb');
    if (!bar) return;
    bar.textContent = '';
    crumbs.forEach((crumb, i) => {
        if (i > 0) bar.append(Object.assign(document.createElement('span'), { className: 'crumb-sep', textContent: '›' }));
        const last = i === crumbs.length - 1;
        if (crumb.viewId && !last) {
            const link = Object.assign(document.createElement('button'), { className: 'crumb', textContent: crumb.label, title: 'Open this diagram (Ctrl/Cmd: in a new tab)' });
            const viewId = crumb.viewId;
            link.addEventListener('click', event => post({ type: 'openView', viewId, newTab: event.ctrlKey || event.metaKey }));
            bar.append(link);
        } else {
            bar.append(Object.assign(document.createElement('span'), { className: last ? 'crumb crumb-current' : 'crumb crumb-plain', textContent: crumb.label }));
        }
    });
}

function elementAt(target: EventTarget | null): string | undefined {
    const element = (target as Element | null)?.closest?.('[data-element]');
    return element?.getAttribute('data-element') ?? undefined;
}

function exportCss(): string {
    return css.join('\n');
}

async function exportDiagram(format: 'svg' | 'png'): Promise<void> {
    const svg = svgElement();
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    for (const element of clone.querySelectorAll('.sysml-selected')) element.classList.remove('sysml-selected');
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    style.textContent = exportCss();
    clone.insertBefore(style, clone.firstChild);
    const markup = new XMLSerializer().serializeToString(clone);
    if (format === 'svg') {
        post({ type: 'exported', format, data: markup });
        return;
    }
    const scale = 2;
    const image = new Image();
    const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
    try {
        await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve();
            image.onerror = () => reject(new Error('Could not rasterize the diagram'));
            image.src = url;
        });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(svg.width.baseVal.value * scale);
        canvas.height = Math.ceil(svg.height.baseVal.value * scale);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas 2D context unavailable');
        context.scale(scale, scale);
        context.drawImage(image, 0, 0);
        post({ type: 'exported', format, data: canvas.toDataURL('image/png') });
    } finally {
        URL.revokeObjectURL(url);
    }
}

// ---------------------------------------------------------------- events

window.addEventListener('message', event => {
    const message = event.data as HostMessage;
    switch (message.type) {
        case 'styles':
            css = message.css;
            themeClass = message.themeClass;
            styleElements.forEach((element, i) => { element.textContent = css[i] ?? ''; });
            if (current) void render(current, true);
            break;
        case 'render':
            void render({
                graph: message.graph, lineJumps: message.settings.lineJumps, snapGrid: message.settings.snapGrid,
                positions: message.positions, movable: message.movable,
            }, message.preserveView);
            break;
        case 'reveal':
            // The editor's element, else the nearest owner the diagram shows; after the next render if not drawn yet.
            if (rendering || !revealNow(message.elementIds)) pendingReveal = message.elementIds;
            break;
        case 'breadcrumb':
            showBreadcrumb(message.crumbs);
            break;
        case 'live':
            liveBadge.hidden = !message.live;
            lockButton.hidden = !message.live;
            break;
        case 'history':
            backButton.disabled = !message.canGoBack;
            forwardButton.disabled = !message.canGoForward;
            break;
        case 'export':
            void exportDiagram(message.format);
            break;
        case 'status':
            status.textContent = message.message;
            break;
    }
});

stage.addEventListener('click', event => {
    if (suppressClick) {
        suppressClick = false;
        return;
    }
    const elementId = elementAt(event.target);
    select(elementId, false);
    if (elementId) post({ type: 'openElement', elementId });
});

stage.addEventListener('dblclick', event => {
    const elementId = elementAt(event.target);
    if (elementId) post({ type: 'drillDown', elementId, newTab: event.ctrlKey || event.metaKey });
});

// Back/Forward: toolbar and the mouse's back and forward buttons (Alt+←/→ are VS Code keybindings).
const backButton = document.getElementById('back') as HTMLButtonElement;
const forwardButton = document.getElementById('forward') as HTMLButtonElement;
backButton.addEventListener('click', () => post({ type: 'back' }));
forwardButton.addEventListener('click', () => post({ type: 'forward' }));
window.addEventListener('mouseup', event => {
    if (event.button === 3) { post({ type: 'back' }); event.preventDefault(); }
    if (event.button === 4) { post({ type: 'forward' }); event.preventDefault(); }
});

viewport.addEventListener('wheel', event => {
    event.preventDefault();
    if (event.shiftKey) {
        view.x -= event.deltaY;
    } else if (event.ctrlKey || event.metaKey || Math.abs(event.deltaY) > 0) {
        const area = viewport.getBoundingClientRect();
        const px = event.clientX - area.left;
        const py = event.clientY - area.top;
        const factor = Math.exp(-event.deltaY * 0.0015);
        const k = Math.min(4, Math.max(0.1, view.k * factor));
        view = { k, x: px - (px - view.x) * (k / view.k), y: py - (py - view.y) * (k / view.k) };
    }
    applyView();
}, { passive: false });

// ---------------------------------------------------------------- moving nodes

/**
 * Marks the nodes that can be dragged, and gives the diagram's context menu
 * (package.json webview/context) what it needs: which node was clicked and
 * whether the view or the node has positions placed by hand.
 */
function markMovable(state: Current): void {
    stage.classList.toggle('movable', state.movable);
    const pinned = state.positions?.nodes ?? {};
    document.body.setAttribute('data-vscode-context', JSON.stringify({
        sysmlHasLayout: Object.keys(pinned).length > 0, preventDefaultContextMenuItems: true,
    }));
    resetButton.disabled = !Object.keys(pinned).length;
    navigationOf.clear();
    const collect = (node: GraphNode): void => {
        if (node.navigation) navigationOf.set(node.id, node.navigation);
        node.children.forEach(collect);
    };
    state.graph.nodes.forEach(collect);
    if (!laidOut) return;
    const movable = new Set<string>();
    const visit = (node: LaidOutNode, parent?: LaidOutNode): void => {
        if (isMovable(node, parent)) movable.add(node.node.id);
        node.children.forEach(child => visit(child, node));
    };
    laidOut.nodes.forEach(node => visit(node));
    for (const group of stage.querySelectorAll<SVGGElement>('g.sysml-node[data-id]')) {
        const id = group.getAttribute('data-id') ?? '';
        const navigation = navigationOf.get(id);
        group.setAttribute('data-vscode-context', JSON.stringify({
            webviewSection: 'node', nodeId: id, sysmlPinned: id in pinned,
            elementId: group.getAttribute('data-element') ?? undefined,
            sysmlHasDefinition: navigation?.hasDefinition ?? false,
            sysmlHasView: navigation?.hasView ?? false,
            sysmlIsDefinition: navigation?.isDefinition ?? false,
        }));
        if (state.movable && movable.has(id)) group.setAttribute('data-movable', '');
    }
}

const navigationOf = new Map<string, NodeNavigation>();
let suppressClick = false;
let move: {
    pointerId: number; group: SVGGElement; nodeId: string;
    /** The node's position relative to its parent before the drag. */
    origin: { x: number; y: number };
    x: number; y: number; dx: number; dy: number; moving: boolean;
} | undefined;

/** A node's top-left corner relative to its parent's (or the frame's), as positions are kept. */
function relativePosition(layout: LaidOutDiagram, nodeId: string): { x: number; y: number } | undefined {
    const find = (nodes: readonly LaidOutNode[], origin: { x: number; y: number }): { x: number; y: number } | undefined => {
        for (const node of nodes) {
            if (node.node.id === nodeId) return { x: node.box.x - origin.x, y: node.box.y - origin.y };
            const inside = find(node.children, node.box);
            if (inside) return inside;
        }
        return undefined;
    };
    return find(layout.nodes, layout.frame.box);
}

stage.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !current?.movable || !laidOut) return;
    const group = (event.target as Element | null)?.closest?.('g.sysml-node[data-movable]') as SVGGElement | null;
    if (!group) return;
    event.stopPropagation();
    const nodeId = group.getAttribute('data-id') ?? '';
    const origin = relativePosition(laidOut, nodeId);
    if (!origin) return;
    move = { pointerId: event.pointerId, group, nodeId, origin, x: event.clientX, y: event.clientY, dx: 0, dy: 0, moving: false };
});
stage.addEventListener('pointermove', event => {
    if (!move || event.pointerId !== move.pointerId) return;
    const dx = (event.clientX - move.x) / view.k;
    const dy = (event.clientY - move.y) / view.k;
    if (!move.moving && Math.hypot(dx, dy) * view.k < 4) return;
    if (!move.moving) {
        move.moving = true;
        stage.setPointerCapture(event.pointerId);
        move.group.classList.add('sysml-dragging');
        svgElement()?.classList.add('sysml-drag-active');
    }
    // The node's new corner snaps to the grid (Alt: no snapping).
    const grid = event.altKey ? 0 : current?.snapGrid ?? 0;
    const snapped = (value: number): number => grid > 0 ? Math.round(value / grid) * grid : Math.round(value);
    move.dx = snapped(move.origin.x + dx) - move.origin.x;
    move.dy = snapped(move.origin.y + dy) - move.origin.y;
    move.group.setAttribute('transform', `translate(${move.dx} ${move.dy})`);
});
const endMove = (event: PointerEvent): void => {
    if (!move || event.pointerId !== move.pointerId) return;
    const done = move;
    move = undefined;
    if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
    if (!done.moving || !laidOut || !current) return;
    suppressClick = true;
    done.group.classList.remove('sysml-dragging');
    if (!done.dx && !done.dy) {
        done.group.removeAttribute('transform');
        svgElement()?.classList.remove('sysml-drag-active');
        return;
    }
    // Every node's position is saved, so the rest of the view stays where it is.
    const positions = snapshotPositions(laidOut, { [done.nodeId]: { x: done.dx, y: done.dy } });
    post({ type: 'savePositions', positions });
    void render({ ...current, positions }, true);
};
stage.addEventListener('pointerup', endMove);
stage.addEventListener('pointercancel', endMove);

const liveBadge = document.getElementById('live-badge') as HTMLElement;
const lockButton = document.getElementById('lock-live') as HTMLButtonElement;
lockButton.addEventListener('click', () => post({ type: 'lockLive' }));
const resetButton = document.getElementById('reset-layout') as HTMLButtonElement;
resetButton.addEventListener('click', () => post({ type: 'resetLayout' }));

let drag: { x: number; y: number; vx: number; vy: number } | undefined;
viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 && event.button !== 1) return;
    if (event.button === 0 && elementAt(event.target)) return;
    drag = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y };
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('panning');
});
viewport.addEventListener('pointermove', event => {
    if (!drag) return;
    view.x = drag.vx + event.clientX - drag.x;
    view.y = drag.vy + event.clientY - drag.y;
    applyView();
});
const endDrag = (): void => { drag = undefined; viewport.classList.remove('panning'); };
viewport.addEventListener('pointerup', endDrag);
viewport.addEventListener('pointercancel', endDrag);

document.getElementById('fit')?.addEventListener('click', fit);
document.getElementById('actual')?.addEventListener('click', () => { view = { ...view, k: 1 }; applyView(); });
document.getElementById('export-svg')?.addEventListener('click', () => void exportDiagram('svg'));
document.getElementById('export-png')?.addEventListener('click', () => void exportDiagram('png'));
window.addEventListener('keydown', event => {
    if (event.key === '0' && (event.ctrlKey || event.metaKey)) { fit(); event.preventDefault(); }
});

applyView();
post({ type: 'ready' });
