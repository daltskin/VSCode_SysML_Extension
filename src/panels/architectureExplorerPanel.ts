import * as vscode from 'vscode';
import { analysisDiagram, modelElementOf } from '../architecture/analysisDiagram';
import {
    answerArchitectureQuestion, buildArchitectureGraph,
    type ArchitectureGraph, type ArchitectureNode, type ArchitectureQuestion
} from '../architecture/architectureGraph';
import { isModelDocument } from '../modelLanguage';
import { LspModelProvider, toVscodeRange } from '../providers/lspModelProvider';
import { checkCancelled, checkLimit, sourceLoadingBudgetBytes, textBytes, withModelProgress } from '../resourceLimits';
import { telemetry } from '../telemetry';
import { operations } from '../telemetry/telemetryService';
import type { ModelSource } from './modelSource';

const QUESTIONS: readonly ArchitectureQuestion[] = ['removal', 'requirements', 'connector', 'trace'];

export interface ImpactAnalysisOptions {
    /** The element to analyze: the innermost declaration at this place. */
    readonly uri?: vscode.Uri;
    readonly position?: vscode.Position;
    /** Analyze it at once ("Analyze Impact…"), with this question. */
    readonly run?: ArchitectureQuestion;
}

/**
 * Impact Analysis: read-only, source-backed engineering queries over the
 * model the diagrams use (modelSource.ts). The subject follows the editor's
 * cursor, and so a click in a diagram, unless pinned; answers are drawn as a
 * diagram (architecture/analysisDiagram.ts) and each element found opens in
 * source or in the diagram it appears in.
 */
export class ArchitectureExplorerPanel {
    static currentPanel: ArchitectureExplorerPanel | undefined;
    private readonly disposables: vscode.Disposable[] = [];
    private readonly uris = new Map<string, vscode.Uri>();
    private graph: ArchitectureGraph | undefined;
    private revision = 0;
    private generation = 0;
    private disposed = false;
    private loadCancellation?: vscode.CancellationTokenSource;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private followTimer: ReturnType<typeof setTimeout> | undefined;
    private refreshing: Promise<void> | undefined;
    private refreshAgain = false;
    private selection?: { uri: string; position?: vscode.Position; run?: ArchitectureQuestion };
    /** Whether the subject follows the editor's cursor (not pinned). */
    private following = true;

    private constructor(
        private readonly panel: vscode.WebviewPanel,
        private readonly provider: LspModelProvider,
        private readonly source: ModelSource,
        extensionUri: vscode.Uri,
    ) {
        panel.webview.onDidReceiveMessage((message: unknown) => void this.receive(message),
            null, this.disposables);
        panel.onDidDispose(() => this.dispose(), null, this.disposables);
        // Stale at once on an edit; loaded again once the language server has re-parsed it, as the diagrams are.
        vscode.workspace.onDidChangeTextDocument(event => {
            if (!this.uris.has(event.document.uri.toString()) || !event.contentChanges.length) return;
            this.graph = undefined;
            this.revision++;
            this.generation++;
            this.loadCancellation?.cancel();
            void this.post({ command: 'invalidated' });
        }, null, this.disposables);
        source.onDidChange(() => {
            if (this.timer) clearTimeout(this.timer);
            this.timer = setTimeout(() => void this.refresh(), 50);
        }, null, this.disposables);
        vscode.window.onDidChangeTextEditorSelection(event => this.followEditor(event.textEditor), null, this.disposables);
        vscode.window.onDidChangeActiveTextEditor(editor => this.followEditor(editor), null, this.disposables);
        panel.webview.html = ArchitectureExplorerPanel.html(panel.webview, extensionUri);
    }

    /** Open Impact Analysis on the element at a place (the editor's cursor by default). */
    static async createOrShow(
        extensionUri: vscode.Uri, provider: LspModelProvider, source: ModelSource, options: ImpactAnalysisOptions = {},
    ): Promise<void> {
        try {
            const editor = vscode.window.activeTextEditor;
            const target = options.uri ?? (editor && isModelDocument(editor.document) ? editor.document.uri : undefined);
            if (!this.currentPanel) {
                const panel = vscode.window.createWebviewPanel('sysmlArchitectureExplorer',
                    'Impact Analysis', vscode.ViewColumn.Beside, {
                        enableScripts: true, retainContextWhenHidden: true,
                        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
                    });
                this.currentPanel = new ArchitectureExplorerPanel(panel, provider, source, extensionUri);
            }
            const explorer = this.currentPanel;
            if (target && /\.(sysml|kerml)$/i.test(target.path)) {
                explorer.selection = { uri: target.toString(), run: options.run,
                    position: options.position ?? (editor?.document.uri.toString() === target.toString()
                        ? editor.selection.active : undefined) };
            }
            explorer.panel.reveal(vscode.ViewColumn.Beside, true);
            telemetry?.panelOpened('architecture');
            if (explorer.graph && explorer.selection) await explorer.applySelection();
            else await explorer.refresh();
        } catch (error) {
            void vscode.window.showErrorMessage(`Impact Analysis: ${String(error)}`);
        }
    }

    /** Dispose subscriptions, deferred refreshes, and the webview. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.loadCancellation?.cancel();
        this.generation++;
        if (this.timer) clearTimeout(this.timer);
        if (this.followTimer) clearTimeout(this.followTimer);
        for (const disposable of this.disposables.splice(0)) disposable.dispose();
        if (ArchitectureExplorerPanel.currentPanel === this) ArchitectureExplorerPanel.currentPanel = undefined;
        this.panel.dispose();
    }

    private async post(message: object): Promise<void> {
        if (!this.disposed) await this.panel.webview.postMessage(message);
    }

    /** The cursor moved: the subject becomes the element there, unless pinned. */
    private followEditor(editor: vscode.TextEditor | undefined): void {
        if (!this.following || !editor || !isModelDocument(editor.document)) return;
        if (this.followTimer) clearTimeout(this.followTimer);
        this.followTimer = setTimeout(() => {
            this.selection = { uri: editor.document.uri.toString(), position: editor.selection.active };
            if (this.graph) void this.applySelection();
        }, 200);
    }

    /** The innermost analysis node declared at the pending selection. */
    private nodeAtSelection(graph: ArchitectureGraph): ArchitectureNode | undefined {
        const selection = this.selection;
        return graph.nodes.filter(node => node.uri === selection?.uri
            && (!selection.position || toVscodeRange(node.range).contains(selection.position)))
            .sort((left, right) => right.range.start.line - left.range.start.line
                || right.range.start.character - left.range.start.character)[0];
    }

    /** Make the pending selection the subject in the webview (and analyze it, if asked to). */
    private async applySelection(): Promise<void> {
        const graph = this.graph;
        if (!graph || !this.selection) return;
        const node = this.nodeAtSelection(graph);
        const run = this.selection.run;
        this.selection = undefined;
        if (node) await this.post({ command: 'select', id: node.id, run, revision: this.revision });
    }

    private async refresh(): Promise<void> {
        if (this.refreshing) { this.refreshAgain = true; return this.refreshing; }
        this.refreshing = this.load();
        try { await this.refreshing; } finally {
            this.refreshing = undefined;
            if (this.refreshAgain && !this.disposed) {
                this.refreshAgain = false;
                await this.refresh();
            }
        }
    }

    private async load(): Promise<void> {
        const generation = ++this.generation;
        this.loadCancellation?.cancel();
        const cancellation = new vscode.CancellationTokenSource();
        this.loadCancellation = cancellation;
        this.graph = undefined;
        await this.post({ command: 'invalidated' });
        try {
            await withModelProgress('Loading Impact Analysis', async (progress, token) => {
            const files = await this.source.files(token);
            if (!files.length) throw new Error('No SysML or KerML files in the workspace.');
            this.uris.clear();
            for (const file of files) this.uris.set(file.toString(), file);
            const documents = [];
            const budget = sourceLoadingBudgetBytes();
            let totalBytes = 0;
            for (const uri of this.uris.values()) {
                checkCancelled(token);
                if (generation !== this.generation || this.disposed) return;
                progress.report({ message: vscode.workspace.asRelativePath(uri) });
                const document = await vscode.workspace.openTextDocument(uri);
                if (budget) {
                    totalBytes += textBytes(document.getText());
                    checkLimit(totalBytes, budget, 'maxTotalBytes');
                }
                const version = document.version;
                const model = await this.provider.getModel(uri.toString(), ['elements', 'relationships'], token);
                checkCancelled(token);
                if (document.version !== version || model.version !== version) {
                    throw new Error('The model is catching up with source edits. Refresh to retry.');
                }
                documents.push({ uri: uri.toString(), label: vscode.workspace.asRelativePath(uri),
                    version, text: document.getText(), elements: model.elements ?? [], relationships: model.relationships ?? [] });
                progress.report({ increment: 100 / this.uris.size });
            }
            if (generation !== this.generation || this.disposed) return;
            const graph = buildArchitectureGraph(documents);
            this.graph = graph;
            const node = this.nodeAtSelection(graph);
            const run = this.selection?.run;
            this.revision++;
            await this.post({ command: 'snapshot', graph, revision: this.revision, selectedId: node?.id, run,
                following: this.following });
            this.selection = undefined;
            }, cancellation.token, true);
        } catch (error) {
            if (generation === this.generation) await this.post({ command: 'error',
                message: error instanceof vscode.CancellationError ? 'Model loading cancelled.' : String(error) });
        } finally {
            if (this.loadCancellation === cancellation) this.loadCancellation = undefined;
            cancellation.dispose();
        }
    }

    /** Open the source of an analysis node, if its document has not changed since the model was loaded. */
    private async showSource(uri: string, range: Parameters<typeof toVscodeRange>[0]): Promise<void> {
        const graph = this.graph as ArchitectureGraph;
        const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(uri));
        if (document.version !== graph.documents.find(candidate => candidate.uri === uri)?.version) {
            throw new Error('Refresh before navigating changed source.');
        }
        await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.One, selection: toVscodeRange(range) });
    }

    private async receive(value: unknown): Promise<void> {
        const started = Date.now();
        let action: typeof operations.architecture[number] | undefined;
        try {
            if (!value || typeof value !== 'object') return;
            const message = value as Record<string, unknown>;
            if (message.command === 'ready') {
                const styles = await this.source.styles?.();
                if (styles) await this.post({ command: 'styles', ...styles });
                if (this.refreshing) await this.refreshing;
                else if (!this.graph) await this.refresh();
                if (this.graph) await this.post({ command: 'snapshot', graph: this.graph,
                    revision: this.revision, following: this.following });
                return;
            }
            if (message.command === 'follow') {
                this.following = message.on === true;
                if (this.following) this.followEditor(vscode.window.activeTextEditor);
                return;
            }
            if (message.command === 'refresh') action = 'refresh';
            else if (message.command === 'navigate' || message.command === 'openDiagram') action = 'navigate';
            else if (message.command === 'navigateEdge') action = 'navigate-edge';
            else if (message.command === 'query' && QUESTIONS.includes(message.question as ArchitectureQuestion)) {
                action = message.question as ArchitectureQuestion;
            }
            if (message.command === 'refresh') {
                await this.refresh();
                if (action) telemetry?.operation('architecture', action,
                    this.graph ? 'success' : 'rejected', Date.now() - started);
                return;
            }
            if (!this.graph || message.revision !== this.revision) throw new Error('The model changed. Refresh and retry.');
            const graph = this.graph;
            if (message.command === 'query') {
                if (!QUESTIONS.includes(message.question as ArchitectureQuestion)
                    || typeof message.selectedId !== 'string'
                    || (message.targetId !== undefined && typeof message.targetId !== 'string')
                    || !Number.isSafeInteger(message.requestId)) throw new Error('Invalid engineering query.');
                const revision = this.revision;
                await withModelProgress('Analyzing impact', async (_progress, token) => {
                    await new Promise(resolve => setTimeout(resolve, 0));
                    checkCancelled(token);
                    if (graph !== this.graph || revision !== this.revision) {
                        throw new vscode.CancellationError();
                    }
                    const answer = answerArchitectureQuestion(graph, message.question as ArchitectureQuestion,
                        message.selectedId as string, message.targetId as string | undefined);
                    checkCancelled(token);
                    const drawing = await this.diagramOf(graph, message.selectedId as string, answer);
                    await this.post({ command: 'answer', answer, revision, requestId: message.requestId, ...drawing });
                });
            } else if (message.command === 'navigate') {
                const node = graph.nodes.find(candidate => candidate.id === message.id);
                if (!node) throw new Error('Element no longer exists.');
                await this.showSource(node.uri, node.range);
            } else if (message.command === 'navigateEdge') {
                const edge = graph.edges.find(candidate => candidate.id === message.id);
                if (!edge?.uri || !edge.range) throw new Error('No source location is available for this link.');
                await this.showSource(edge.uri, edge.range);
            } else if (message.command === 'openDiagram') {
                const node = graph.nodes.find(candidate => candidate.id === message.id);
                const element = node && modelElementOf(await this.source.index(), node);
                if (!element) throw new Error('This element is not in the diagram model yet: save the file and retry.');
                await vscode.commands.executeCommand('sysml.diagrams.showElement', element.id);
            } else if (message.command === 'pickSubject') {
                const picked = await vscode.window.showQuickPick(graph.nodes.map(node => ({
                    label: node.name, description: node.type, detail: node.qualifiedName, id: node.id,
                })), { placeHolder: 'Element to analyze', matchOnDetail: true });
                if (picked) await this.post({ command: 'select', id: picked.id, revision: this.revision });
            }
            if (action) telemetry?.operation('architecture', action, 'success', Date.now() - started);
        } catch (error) {
            if (action) telemetry?.operation('architecture', action,
                error instanceof vscode.CancellationError ? 'cancelled' : 'rejected', Date.now() - started);
            await this.post({ command: 'error', message: String(error) });
        }
    }

    /** The answer drawn as a diagram, from the model the diagrams use; none if that model is not available. */
    private async diagramOf(graph: ArchitectureGraph, subjectId: string, answer: ReturnType<typeof answerArchitectureQuestion>): Promise<object> {
        try {
            const index = await this.source.index();
            return index ? analysisDiagram(index, graph, subjectId, answer) : {};
        } catch {
            return {};
        }
    }

    /** CSP-restricted shell; model text is delivered only through structured messages. */
    static html(webview: vscode.Webview, extensionUri: vscode.Uri): string {
        const resource = (path: string) => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', path));
        const nonce = Array.from({ length: 32 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
        return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${resource('vendor/codicon.css')}">
<link rel="stylesheet" href="${resource('ui/sysml-ui.css')}">
<link rel="stylesheet" href="${resource('webview/architectureExplorer.css')}">
<style data-sysml="base"></style><style data-sysml="theme"></style><style data-sysml="user"></style>
<title>Impact Analysis</title></head><body class="sysml-ui">
<header class="ui-panel-header"><h1 class="ui-frame-tab">Impact Analysis</h1><span id="scope" class="muted"></span><div class="actions">
<button id="follow" class="ui-icon-button" aria-pressed="true" title="Follow the cursor: the element at the cursor, or clicked in a diagram, is analyzed (click to pin the current one)" aria-label="Follow the cursor"><span class="codicon codicon-pinned"></span></button>
<button id="refresh" class="ui-icon-button" title="Refresh model" aria-label="Refresh model"><span class="codicon codicon-refresh"></span></button></div></header>
<div id="status" role="status" aria-live="polite">Loading model...</div>
<main><section class="query" aria-label="Engineering query">
<div class="subject"><span id="selected-kind" class="ui-keyword"></span><strong id="selected">Place the cursor on an element</strong>
<button id="pick" class="ui-icon-button" title="Choose the element to analyze" aria-label="Choose the element to analyze"><span class="codicon codicon-search"></span></button>
<button id="source" class="ui-icon-button" title="Open in source" aria-label="Open in source" disabled><span class="codicon codicon-go-to-file"></span></button>
<button id="diagram" class="ui-icon-button" title="Open in its diagram" aria-label="Open in its diagram" disabled><span class="codicon codicon-type-hierarchy"></span></button></div>
<label for="question">Question</label><select id="question">
<option value="removal">What breaks if I remove this?</option>
<option value="requirements">Show every requirement impacted by this element</option>
<option value="connector">Why does this connector exist?</option>
<option value="trace">Show the shortest trace to implementation</option></select>
<div id="target-field" hidden><label for="target">Implementation</label><select id="target"></select></div>
<button id="ask" disabled><span class="codicon codicon-search"></span>Analyze</button></section>
<div class="graph-toolbar"><span id="trace-count">Analyze to draw the elements reached</span><div class="actions">
<button id="fit" class="ui-icon-button" title="Fit to window" aria-label="Fit to window"><span class="codicon codicon-screen-full"></span></button>
<button id="actual" class="ui-icon-button" title="Zoom to 100%" aria-label="Zoom to 100%"><span class="codicon codicon-screen-normal"></span></button></div></div>
<div id="graph" role="img" aria-label="Elements and links reached"><svg id="probe" class="sysml-diagram" aria-hidden="true"></svg></div>
<section id="answer" aria-label="Engineering answer" aria-live="polite"><h2 id="answer-title"></h2>
<p id="summary"></p><nav id="finding-pages" class="pagination" aria-label="Finding pages" hidden></nav><ol id="findings"></ol><ul id="caveats"></ul></section>
</main><script nonce="${nonce}" src="${resource('vendor/elk.bundled.js')}"></script>
<script nonce="${nonce}" src="${resource('diagram-v2/analysis.js')}"></script></body></html>`;
    }
}
