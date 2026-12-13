/**
 * Webview side of Impact Analysis (panels/architectureExplorerPanel.ts): the
 * subject, the question and the answer. The elements an answer reaches are
 * drawn with the diagrams' own pipeline and stylesheets (the host builds the
 * graph, architecture/analysisDiagram.ts); clicking a finding marks its trace
 * in the drawing, clicking a node analyzes that element.
 */

import type { ElkLike } from '../../diagram/layout/layout';
import { metricsFromProperties } from '../../diagram/layout/metrics';
import { renderDiagram } from '../../diagram/pipeline';
import type { DiagramGraph } from '../../diagram/views/graph';
import { CanvasMeasurer } from '../../diagram/webview/canvasMeasurer.browser';
import type { ArchitectureAnswer, ArchitectureEdge, ArchitectureFinding, ArchitectureGraph, ArchitectureNode } from '../architectureGraph';

declare const ELK: new () => ElkLike;
declare function acquireVsCodeApi(): { postMessage(message: unknown): void; getState(): unknown; setState(state: unknown): void };

interface Saved { question?: string; targetId?: string }

const vscode = acquireVsCodeApi();
const elk = new ELK();
const byId = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const saved = (vscode.getState() ?? {}) as Saved;
const graphArea = byId<HTMLDivElement>('graph');
const probe = document.getElementById('probe') as unknown as SVGSVGElement;
const stage = document.createElement('div');
stage.className = 'stage';
graphArea.append(stage);
const styleElements = [...document.querySelectorAll<HTMLStyleElement>('style[data-sysml]')];

let graph: ArchitectureGraph = { nodes: [], edges: [], documents: [] } as unknown as ArchitectureGraph;
let revision = 0;
let requestId = 0;
let stale = true;
let selectedId: string | undefined;
let themeClass = 'sysml-theme-document';
let answer: ArchitectureAnswer | undefined;
let drawing: DiagramGraph | undefined;
let traced: ArchitectureFinding | undefined;
let findingPage = 0;
let view = { x: 0, y: 0, k: 1 };
let renderToken = 0;
const findingPageSize = 25;
const nodeById = new Map<string, ArchitectureNode>();
const edgeById = new Map<string, ArchitectureEdge>();

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
};
const icon = (name: string): HTMLSpanElement => element('span', undefined, `codicon codicon-${name}`);
const send = (command: string, data: object = {}): void => vscode.postMessage({ command, revision, ...data });
const status = (text: string, error = false): void => {
    byId('status').textContent = text;
    byId('status').classList.toggle('error', error);
};
const persist = (): void => vscode.setState({ question: byId<HTMLSelectElement>('question').value, targetId: byId<HTMLSelectElement>('target').value });

// ---------------------------------------------------------------- drawing

function applyView(): void {
    stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
}

function fit(): void {
    const svg = stage.querySelector<SVGSVGElement>('svg.sysml-diagram');
    if (!svg) return;
    const width = svg.width.baseVal.value;
    const height = svg.height.baseVal.value;
    const k = Math.min(1, Math.max(0.1, Math.min((graphArea.clientWidth - 24) / width, (graphArea.clientHeight - 24) / height)));
    view = { k, x: (graphArea.clientWidth - width * k) / 2, y: Math.max(12, (graphArea.clientHeight - height * k) / 2) };
    applyView();
}

async function draw(): Promise<void> {
    const token = ++renderToken;
    if (!drawing) { stage.replaceChildren(); return; }
    probe.setAttribute('class', `sysml-diagram ${themeClass}`);
    const computed = getComputedStyle(probe);
    try {
        const result = await renderDiagram(drawing, {
            elk, measurer: new CanvasMeasurer(probe),
            metrics: metricsFromProperties(property => computed.getPropertyValue(property)),
            svg: { classes: [themeClass] },
        });
        if (token !== renderToken) return;
        stage.innerHTML = result.svg;
        markTrace();
        fit();
    } catch (error) {
        if (token === renderToken) status(`Layout failed: ${error instanceof Error ? error.message : String(error)}`, true);
    }
}

/** The subject marked; a chosen finding's trace marked and the rest dimmed. */
function markTrace(): void {
    const nodes = new Set(traced ? [traced.nodeId, ...traced.nodeIds] : []);
    const edges = new Set(traced?.edgeIds ?? []);
    for (const id of edges) {
        const edge = edgeById.get(id);
        if (edge) nodes.add(edge.source).add(edge.target).add(edge.evidenceId);
    }
    for (const item of stage.querySelectorAll<SVGGElement>('.sysml-node, .sysml-edge')) {
        const id = item.getAttribute('data-id') ?? '';
        const isEdge = item.classList.contains('sysml-edge');
        const on = isEdge ? edges.has(id.replace(/-target$/, '')) : nodes.has(id);
        item.classList.toggle('sysml-traced', !!traced && on);
        item.classList.toggle('sysml-dimmed', !!traced && !on && id !== selectedId);
        item.classList.toggle('sysml-selected', !isEdge && id === selectedId);
    }
}

let drag: { x: number; y: number; moved: boolean } | undefined;
graphArea.addEventListener('pointerdown', event => {
    drag = { x: event.clientX, y: event.clientY, moved: false };
    graphArea.setPointerCapture(event.pointerId);
});
graphArea.addEventListener('pointermove', event => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag = { x: event.clientX, y: event.clientY, moved: true };
    view.x += dx;
    view.y += dy;
    applyView();
});
graphArea.addEventListener('pointerup', event => {
    const moved = drag?.moved;
    drag = undefined;
    graphArea.releasePointerCapture(event.pointerId);
    if (moved) return;
    // A click on a node analyzes that element.
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.sysml-node');
    const id = target?.getAttribute('data-id');
    if (id && nodeById.has(id) && id !== selectedId) select(id);
});
graphArea.addEventListener('dblclick', event => {
    const id = (event.target as Element).closest('.sysml-node')?.getAttribute('data-id');
    if (id && nodeById.has(id)) send('navigate', { id });
});
graphArea.addEventListener('wheel', event => {
    event.preventDefault();
    const area = graphArea.getBoundingClientRect();
    const k = Math.min(3, Math.max(0.1, view.k * Math.exp(-event.deltaY * 0.0015)));
    const px = event.clientX - area.left;
    const py = event.clientY - area.top;
    view = { k, x: px - (px - view.x) * k / view.k, y: py - (py - view.y) * k / view.k };
    applyView();
}, { passive: false });

// ---------------------------------------------------------------- query

function updateControls(): void {
    const question = byId<HTMLSelectElement>('question').value;
    const known = !!selectedId && nodeById.has(selectedId);
    byId<HTMLButtonElement>('ask').disabled = stale || !known || (question === 'trace' && !byId<HTMLSelectElement>('target').value);
    byId<HTMLButtonElement>('source').disabled = stale || !known;
    byId<HTMLButtonElement>('diagram').disabled = stale || !known;
    byId('target-field').hidden = question !== 'trace';
}

function showSubject(): void {
    const node = selectedId ? nodeById.get(selectedId) : undefined;
    byId('selected-kind').textContent = node ? `«${node.type}»` : '';
    byId('selected').textContent = node ? node.qualifiedName : 'Place the cursor on an element';
    byId('selected').title = node ? node.qualifiedName : '';
}

function select(id: string, question?: string): void {
    if (stale || !nodeById.has(id)) return;
    selectedId = id;
    if (question) byId<HTMLSelectElement>('question').value = question;
    showSubject();
    updateControls();
    persist();
    query();
}

function clearAnswer(): void {
    answer = undefined;
    traced = undefined;
    drawing = undefined;
    findingPage = 0;
    byId('answer-title').textContent = '';
    byId('summary').textContent = '';
    byId('findings').replaceChildren();
    byId('finding-pages').replaceChildren();
    byId('finding-pages').hidden = true;
    byId('caveats').replaceChildren();
}

function query(): void {
    clearAnswer();
    if (byId<HTMLButtonElement>('ask').disabled) {
        status(stale ? 'Refreshing model...' : 'Choose an implementation to trace to.');
        return;
    }
    status('Analyzing modeled relationships...');
    send('query', { selectedId, question: byId<HTMLSelectElement>('question').value,
        targetId: byId<HTMLSelectElement>('target').value || undefined, requestId: ++requestId });
}

function renderPager(page: number, count: number, changePage: (page: number) => void): void {
    const container = byId('finding-pages');
    const pages = Math.max(1, Math.ceil(count / findingPageSize));
    container.hidden = pages === 1;
    const button = (name: string, label: string, to: number, disabled: boolean): HTMLButtonElement => {
        const result = element('button', undefined, 'ui-icon-button');
        result.title = label;
        result.setAttribute('aria-label', label);
        result.append(icon(name));
        result.disabled = disabled;
        result.addEventListener('click', () => changePage(to));
        return result;
    };
    container.replaceChildren(button('chevron-left', 'Previous findings', page - 1, page === 0),
        element('span', `${page + 1} / ${pages} (${count} findings)`), button('chevron-right', 'Next findings', page + 1, page === pages - 1));
}

function renderFindings(): void {
    const findings = answer?.findings ?? [];
    const offset = findingPage * findingPageSize;
    const list = byId<HTMLOListElement>('findings');
    list.start = offset + 1;
    list.replaceChildren(...findings.slice(offset, offset + findingPageSize).map(finding => {
        const item = element('li');
        const label = element('button', finding.text, 'finding');
        label.title = 'Mark its trace in the drawing';
        label.setAttribute('aria-pressed', String(traced === finding));
        label.addEventListener('click', () => {
            traced = traced === finding ? undefined : finding;
            markTrace();
            renderFindings();
        });
        const actions = element('span', undefined, 'finding-actions');
        const action = (name: string, title: string, command: string): HTMLButtonElement => {
            const button = element('button', undefined, 'ui-icon-button');
            button.title = title;
            button.setAttribute('aria-label', `${title}: ${finding.text}`);
            button.append(icon(name));
            button.addEventListener('click', () => send(command, { id: finding.nodeId }));
            return button;
        };
        actions.append(action('go-to-file', 'Open in source', 'navigate'), action('type-hierarchy', 'Open in its diagram', 'openDiagram'));
        const details = element('details', undefined, 'finding-details');
        details.append(element('summary', `${finding.edgeIds.length} modeled link${finding.edgeIds.length === 1 ? '' : 's'}`));
        details.addEventListener('toggle', () => {
            if (!details.open || details.childElementCount > 1) return;
            const path = element('div', undefined, 'path');
            for (const id of finding.edgeIds) {
                const edge = edgeById.get(id);
                if (!edge) continue;
                const link = element('button', undefined, 'path-link');
                link.append(element('span', nodeById.get(edge.source)?.name ?? ''), element('span', ` «${edge.kind}» `, 'ui-keyword'),
                    element('span', nodeById.get(edge.target)?.name ?? ''));
                link.title = 'Open the relationship declaration';
                link.disabled = !edge.uri || !edge.range;
                link.addEventListener('click', () => send('navigateEdge', { id }));
                path.append(link);
            }
            details.append(path);
        });
        item.append(label, actions, details);
        return item;
    }));
    renderPager(findingPage, findings.length, page => { findingPage = page; renderFindings(); });
}

function showAnswer(next: ArchitectureAnswer, graphOfAnswer: DiagramGraph | undefined, omitted: number): void {
    answer = next;
    drawing = graphOfAnswer;
    byId('answer-title').textContent = next.title;
    byId('summary').textContent = next.summary;
    byId('caveats').replaceChildren(...next.caveats.map(text => element('li', text)));
    const count = graphOfAnswer?.nodes.length ?? 0;
    byId('trace-count').textContent = graphOfAnswer
        ? `${count} element${count === 1 ? '' : 's'} reached${omitted ? `, ${omitted} more not drawn` : ''} · click a finding to mark its trace`
        : 'Not drawn: the diagram model is not available';
    renderFindings();
    void draw();
    status('');
}

// ---------------------------------------------------------------- messages

byId<HTMLSelectElement>('question').value = saved.question ?? 'removal';
byId('question').addEventListener('change', () => { updateControls(); persist(); query(); });
byId('target').addEventListener('change', () => { updateControls(); persist(); query(); });
byId('ask').addEventListener('click', query);
byId('pick').addEventListener('click', () => send('pickSubject'));
byId('source').addEventListener('click', () => send('navigate', { id: selectedId }));
byId('diagram').addEventListener('click', () => send('openDiagram', { id: selectedId }));
byId('refresh').addEventListener('click', () => send('refresh'));
byId('fit').addEventListener('click', fit);
byId('actual').addEventListener('click', () => { view = { x: 12, y: 12, k: 1 }; applyView(); });
const follow = byId<HTMLButtonElement>('follow');
const showFollowing = (on: boolean): void => {
    follow.setAttribute('aria-pressed', String(on));
    follow.replaceChildren(icon(on ? 'pinned' : 'pin'));
    follow.title = on
        ? 'Following the cursor: the element at the cursor, or clicked in a diagram, is analyzed (click to keep this one)'
        : 'Kept: click to follow the cursor again';
};
follow.addEventListener('click', () => {
    const on = follow.getAttribute('aria-pressed') !== 'true';
    showFollowing(on);
    send('follow', { on });
});
new ResizeObserver(() => { if (stage.firstChild) fit(); }).observe(graphArea);

window.addEventListener('message', event => {
    const message = event.data as Record<string, unknown> & { command?: string };
    if (!message || typeof message !== 'object') return;
    switch (message.command) {
        case 'styles': {
            const css = message.css as readonly string[];
            themeClass = message.themeClass as string;
            styleElements.forEach((style, i) => { style.textContent = css[i] ?? ''; });
            if (drawing) void draw();
            break;
        }
        case 'snapshot': {
            clearAnswer();
            stage.replaceChildren();
            graph = message.graph as ArchitectureGraph;
            revision = message.revision as number;
            stale = false;
            nodeById.clear();
            edgeById.clear();
            for (const node of graph.nodes) nodeById.set(node.id, node);
            for (const edge of graph.edges) edgeById.set(edge.id, edge);
            if (typeof message.following === 'boolean') showFollowing(message.following);
            byId('scope').textContent = `${graph.documents.length} files · ${graph.nodes.length} elements`;
            const target = byId<HTMLSelectElement>('target');
            const targetId = target.value || saved.targetId || '';
            const none = element('option', 'Choose implementation');
            none.value = '';
            target.replaceChildren(none, ...graph.nodes
                .filter(node => /part|action|interface|state|constraint/.test(node.type))
                .map(node => { const option = element('option', node.qualifiedName); option.value = node.id; return option; }));
            target.value = targetId;
            const id = (message.selectedId as string | undefined) ?? (selectedId && nodeById.has(selectedId) ? selectedId : undefined);
            if (id) select(id, message.run as string | undefined);
            else {
                selectedId = undefined;
                showSubject();
                updateControls();
                byId('trace-count').textContent = 'Place the cursor on an element, or choose one';
                status(graph.nodes.length ? '' : 'No model elements found.');
            }
            break;
        }
        case 'select':
            if (message.revision === revision && typeof message.id === 'string'
                && (message.id !== selectedId || message.run)) select(message.id, message.run as string | undefined);
            break;
        case 'answer':
            if (!stale && message.revision === revision && message.requestId === requestId) {
                showAnswer(message.answer as ArchitectureAnswer, message.graph as DiagramGraph | undefined, (message.omitted as number) ?? 0);
            }
            break;
        case 'invalidated':
            stale = true;
            requestId++;
            updateControls();
            status('Refreshing model...');
            break;
        case 'error':
            status(message.message as string, true);
            break;
    }
});
send('ready');
