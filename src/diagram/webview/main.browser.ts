/**
 * Webview side of a document-style diagram panel: applies the stylesheets,
 * measures text with the resulting fonts, lays out and renders the graph the
 * extension host sends, and handles pan/zoom, selection, navigation and export.
 */

import type { ElkLike, LaidOutDiagram } from '../layout/layout';
import { applyEdit, movableNodeIds } from '../layout/layoutEdits';
import { hasPlacements, type ViewPositions } from '../layout/positions';
import { metricsFromProperties } from '../layout/metrics';
import { renderDiagram } from '../pipeline';
import type { ArrangeAction, HostMessage, WebviewMessage } from '../protocol';
import type { DiagramGraph, GraphNode, LayoutDirection, NodeNavigation } from '../views/graph';
import type { ViewKind } from '../views/viewSpec';
import { CanvasMeasurer } from './canvasMeasurer.browser';
import { DiagramEditor } from './editor.browser';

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
        markContext(next);
        editor.refresh();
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
    for (const element of clone.querySelectorAll('.sysml-edit-overlay, .sysml-edit-hit')) element.remove();
    for (const element of clone.querySelectorAll('[data-vscode-context]')) element.removeAttribute('data-vscode-context');
    for (const element of clone.querySelectorAll('[data-movable]')) element.removeAttribute('data-movable');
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
            showDirection(message.positions?.direction, message.settings.defaultDirection ?? 'auto', message.movable);
            void render({
                graph: message.graph, lineJumps: message.settings.lineJumps, snapGrid: message.settings.snapGrid,
                positions: message.positions, movable: message.movable,
            }, message.preserveView && !directionChanged);
            directionChanged = false;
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
        case 'viewKinds':
            showViewKinds(message.kinds, message.current);
            break;
        case 'history':
            backButton.disabled = !message.canGoBack;
            forwardButton.disabled = !message.canGoForward;
            break;
        case 'export':
            void exportDiagram(message.format);
            break;
        case 'layoutHistory':
            undoButton.disabled = !message.canUndo;
            redoButton.disabled = !message.canRedo;
            break;
        case 'arrange':
            editor.arrange(message.action);
            break;
        case 'status':
            status.textContent = message.message;
            break;
    }
});

stage.addEventListener('click', event => {
    if (editor.consumeClick()) return;
    // Shift+click adds a node to the selection (or takes it away) without opening it.
    editor.clickAt(event.target, event.shiftKey);
    if (event.shiftKey) return;
    const elementId = elementAt(event.target);
    select(elementId, false);
    if (elementId) post({ type: 'openElement', elementId });
});

stage.addEventListener('dblclick', event => {
    const elementId = elementAt(event.target);
    if (elementId) post({ type: 'drillDown', elementId, newTab: event.ctrlKey || event.metaKey });
});

// Layout direction: the view's own choice, kept in its layout file; "Default" follows the setting.
const DIRECTION_LABELS: Readonly<Record<LayoutDirection, string>> = { auto: 'auto by kind', down: 'top to bottom', right: 'left to right' };
const directionSelect = document.getElementById('direction') as HTMLSelectElement;
/** The next render follows a change of direction: fit the new shape to the window. */
let directionChanged = false;
function showDirection(chosen: LayoutDirection | undefined, fallback: LayoutDirection, movable: boolean): void {
    const defaultOption = directionSelect.querySelector<HTMLOptionElement>('option[value="default"]');
    if (defaultOption) defaultOption.textContent = `Default (${DIRECTION_LABELS[fallback]})`;
    directionSelect.value = chosen ?? 'default';
    directionSelect.disabled = !movable;
}
directionSelect.addEventListener('change', () => {
    directionChanged = true;
    post({ type: 'setDirection', direction: directionSelect.value as LayoutDirection | 'default' });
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

// ---------------------------------------------------------------- editing the layout

const navigationOf = new Map<string, NodeNavigation>();

const editor = new DiagramEditor(stage, {
    svg: svgElement,
    layout: () => laidOut,
    // A sequence view is laid out from the model's order only.
    editable: () => !!current?.movable && current.graph.layout !== 'sequence',
    grid: () => current?.snapGrid ?? 0,
    commit: edit => {
        if (!laidOut || !current) return;
        const positions = applyEdit(laidOut, current.positions, edit);
        post({ type: 'savePositions', positions });
        void render({ ...current, positions }, true);
    },
    selectionChanged: ids => {
        arrangeSelect.disabled = !current?.movable || ids.length < 2;
        markBody();
    },
});

/** The diagram's context for its menus (package.json webview/context): the view as a whole. */
function markBody(): void {
    const positions = current?.positions;
    const hidden = positions?.hidden?.length ?? 0;
    const selection = editor.selectedNodes;
    document.body.setAttribute('data-vscode-context', JSON.stringify({
        preventDefaultContextMenuItems: true,
        sysmlHasLayout: hasPlacements(positions),
        sysmlHasHidden: hidden > 0,
        sysmlEditable: !!current?.movable,
        sysmlSelected: selection.length,
        sysmlSelection: selection,
    }));
}

/**
 * Marks the nodes that can be dragged, and gives every node, edge and label
 * the context its menu needs: which one was clicked and whether it has been
 * placed by hand.
 */
function markContext(state: Current): void {
    stage.classList.toggle('movable', state.movable);
    const positions = state.positions;
    const pinned = positions?.nodes ?? {};
    const hidden = positions?.hidden?.length ?? 0;
    resetButton.disabled = !hasPlacements(positions);
    showHiddenButton.hidden = hidden === 0;
    (document.getElementById('hidden-count') as HTMLElement).textContent = String(hidden);
    showHiddenButton.title = `Show the ${hidden} element${hidden === 1 ? '' : 's'} hidden from this view again`;
    markBody();
    navigationOf.clear();
    const collect = (node: GraphNode): void => {
        if (node.navigation) navigationOf.set(node.id, node.navigation);
        node.children.forEach(collect);
    };
    state.graph.nodes.forEach(collect);
    const movable = laidOut ? movableNodeIds(laidOut) : new Set<string>();
    for (const group of stage.querySelectorAll<SVGGElement>('g.sysml-node[data-id]')) {
        const id = group.getAttribute('data-id') ?? '';
        const navigation = navigationOf.get(id);
        group.setAttribute('data-vscode-context', JSON.stringify({
            webviewSection: 'node', nodeId: id, sysmlPinned: id in pinned,
            elementId: group.getAttribute('data-element') ?? undefined,
            sysmlHasDefinition: navigation?.hasDefinition ?? false,
            sysmlHasView: navigation?.hasView ?? false,
            sysmlShowAs: navigation?.showAs ?? false,
            sysmlIsDefinition: navigation?.isDefinition ?? false,
        }));
        if (state.movable && movable.has(id)) group.setAttribute('data-movable', '');
    }
    for (const group of stage.querySelectorAll<SVGGElement>('g.sysml-edge[data-id]')) {
        const id = group.getAttribute('data-id') ?? '';
        group.setAttribute('data-vscode-context', JSON.stringify({
            webviewSection: 'edge', edgeId: id, elementId: group.getAttribute('data-element') ?? undefined,
            sysmlRoutePinned: !!positions?.edges?.[id],
        }));
    }
    for (const group of stage.querySelectorAll<SVGGElement>('[data-label]')) {
        const key = group.getAttribute('data-label') ?? '';
        group.setAttribute('data-vscode-context', JSON.stringify({
            webviewSection: 'label', labelKey: key, sysmlLabelPinned: !!positions?.labels?.[key],
        }));
    }
}

const liveBadge = document.getElementById('live-badge') as HTMLElement;
const lockButton = document.getElementById('lock-live') as HTMLButtonElement;
lockButton.addEventListener('click', () => post({ type: 'lockLive' }));
const resetButton = document.getElementById('reset-layout') as HTMLButtonElement;
resetButton.addEventListener('click', () => post({ type: 'resetLayout' }));
const undoButton = document.getElementById('undo-layout') as HTMLButtonElement;
const redoButton = document.getElementById('redo-layout') as HTMLButtonElement;
undoButton.addEventListener('click', () => post({ type: 'undoLayout' }));
redoButton.addEventListener('click', () => post({ type: 'redoLayout' }));
const showHiddenButton = document.getElementById('show-hidden') as HTMLButtonElement;
showHiddenButton.addEventListener('click', () => post({ type: 'showHidden' }));
const viewKindSelect = document.getElementById('view-kind') as HTMLSelectElement;
viewKindSelect.addEventListener('change', () => {
    const kind = viewKindSelect.value as ViewKind;
    if (kind) post({ type: 'showAs', kind });
});

/** The kinds the view's element can be shown as, the one shown selected; hidden for a declared view. */
function showViewKinds(kinds: readonly { kind: ViewKind; label: string; standard: boolean }[], current: ViewKind): void {
    viewKindSelect.textContent = '';
    for (const { kind, label, standard } of kinds) {
        viewKindSelect.append(new Option(standard ? `${label} (standard)` : label, kind, false, kind === current));
    }
    viewKindSelect.hidden = kinds.length === 0;
    viewKindSelect.disabled = kinds.length < 2;
}

const arrangeSelect = document.getElementById('arrange') as HTMLSelectElement;
arrangeSelect.addEventListener('change', () => {
    const action = arrangeSelect.value as ArrangeAction | '';
    arrangeSelect.value = '';
    if (action) editor.arrange(action);
});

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
    if ((event.target as Element | null)?.closest?.('select, input, textarea')) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (key === '0' && mod) { fit(); event.preventDefault(); return; }
    // Undo/redo of layout edits. VS Code's own Undo does nothing in a webview, so the keys are handled here.
    if (mod && key === 'z') { post({ type: event.shiftKey ? 'redoLayout' : 'undoLayout' }); event.preventDefault(); return; }
    if (mod && key === 'y') { post({ type: 'redoLayout' }); event.preventDefault(); return; }
    if (mod && key === 'a') { editor.selectAll(); event.preventDefault(); return; }
    if (event.key === 'Escape') { editor.clear(); return; }
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const arrow = arrows[event.key];
    if (arrow && !mod && !event.altKey && editor.selectedNodes.length) {
        // By the grid; Shift: by a pixel (Alt+←/→ are Back and Forward).
        const step = event.shiftKey ? 1 : Math.max(1, current?.snapGrid ?? 1);
        editor.nudge(arrow[0] * step, arrow[1] * step);
        event.preventDefault();
    }
});

applyView();
post({ type: 'ready' });
