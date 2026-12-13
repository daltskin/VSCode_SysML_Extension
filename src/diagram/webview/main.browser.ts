/**
 * Webview side of a document-style diagram panel: applies the stylesheets,
 * measures text with the resulting fonts, lays out and renders the graph the
 * extension host sends, and handles pan/zoom, selection, navigation and export.
 */

import type { ElkLike } from '../layout/layout';
import { metricsFromProperties } from '../layout/metrics';
import { renderDiagram } from '../pipeline';
import type { HostMessage, WebviewMessage } from '../protocol';
import type { DiagramGraph } from '../views/graph';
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
let current: { graph: DiagramGraph; lineJumps: boolean } | undefined;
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

async function render(graph: DiagramGraph, lineJumps: boolean, preserveView: boolean): Promise<void> {
    const token = ++renderToken;
    current = { graph, lineJumps };
    probe.setAttribute('class', `sysml-diagram ${themeClass}`);
    const computed = getComputedStyle(probe);
    const metrics = metricsFromProperties(property => computed.getPropertyValue(property));
    try {
        const result = await renderDiagram(graph, {
            elk, measurer: new CanvasMeasurer(probe), metrics, lineJumps, svg: { classes: [themeClass] },
        });
        if (token !== renderToken) return;
        const firstRender = !svgElement();
        stage.innerHTML = result.svg;
        if (selectedId) select(selectedId, false);
        if (firstRender || !preserveView) fit(); else applyView();
        status.textContent = '';
        post({ type: 'rendered', nodes: result.scene.nodes.length, edges: result.scene.edges.length, width: result.scene.width, height: result.scene.height });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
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
            if (current) void render(current.graph, current.lineJumps, true);
            break;
        case 'render':
            void render(message.graph, message.settings.lineJumps, message.preserveView);
            break;
        case 'reveal': {
            // The editor's element, else the nearest owner the diagram shows.
            const shown = message.elementIds.find(id => stage.querySelector(`[data-element="${CSS.escape(id)}"]`));
            if (shown) select(shown, true);
            break;
        }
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
