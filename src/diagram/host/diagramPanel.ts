/**
 * A document-style diagram in its own editor tab: one panel per view, titled
 * with the view's name. Opening a view that already has a panel reveals it.
 * Drilling down shows the element's standard view in the same panel, with
 * Back/Forward as in a browser (Alt+←/→).
 *
 * The live diagram is a panel of its own, beside the editor, that shows the
 * diagram of the element at the cursor and changes as the cursor moves
 * (views/decomposition.ts `liveViewFor`), like Markdown's preview. Locking it
 * makes it an ordinary panel of its view.
 */

import * as vscode from 'vscode';
import type { ModelIndex } from '../model/modelIndex';
import { buildDiagramGraph } from '../pipeline';
import type { ArrangeAction, HostMessage, WebviewMessage } from '../protocol';
import { withHidden, withoutNode, type ViewPositions } from '../layout/positions';
import { NavigationHistory } from '../views/viewAuthoring';
import { breadcrumb, definitionOf, drillTargets, usagesOf } from '../views/decomposition';
import { automaticView, parseViewId, VIEW_KIND_TITLES, type ViewSpec } from '../views/viewSpec';
import { shortLabel } from '../notation/labels';
import type { DiagramHost } from './diagramHost';
import { createNonce, webviewHtml } from './webviewHtml';

export class DiagramPanel implements vscode.Disposable {
    static readonly viewType = 'sysml.documentDiagram';
    private static readonly panels = new Map<string, DiagramPanel>();
    private static active: DiagramPanel | undefined;
    private static live: DiagramPanel | undefined;
    /** When a diagram last moved the editor's cursor to an element's source (a click). */
    private static lastSourceJump = 0;
    private static readonly shownChanged = new vscode.EventEmitter<string | undefined>();
    /** The view of the active diagram panel changed (another panel, or navigation within it): its id. */
    static readonly onDidChangeShownView = DiagramPanel.shownChanged.event;

    private readonly disposables: vscode.Disposable[] = [];
    private ready = false;
    private pendingExport: 'svg' | 'png' | undefined;
    private index: ModelIndex | undefined;
    private readonly history: NavigationHistory<string>;
    /** Elements to select once the next render is drawn. */
    private revealAfterRender: readonly string[] | undefined;
    /** Undo and redo of layout edits, per view shown in this panel. */
    private readonly layoutHistories = new Map<string, { undo: (ViewPositions | undefined)[]; redo: (ViewPositions | undefined)[] }>();

    static open(host: DiagramHost, viewId: string, column = vscode.ViewColumn.Active): DiagramPanel {
        const existing = DiagramPanel.panels.get(viewId);
        if (existing) {
            existing.panel.reveal(column);
            return existing;
        }
        const panel = vscode.window.createWebviewPanel(DiagramPanel.viewType, 'SysML Diagram', column, {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [vscode.Uri.joinPath(host.extensionUri, 'media')],
        });
        const created = new DiagramPanel(host, viewId, panel);
        DiagramPanel.panels.set(viewId, created);
        return created;
    }

    /**
     * Show the live diagram beside the editor, keeping the focus in the
     * editor; with a view, show that view in it.
     */
    static openLive(host: DiagramHost, viewId: string, reveal?: readonly string[]): DiagramPanel {
        const existing = DiagramPanel.live;
        if (existing) {
            existing.panel.reveal(undefined, true);
            existing.follow(viewId, reveal ?? []);
            return existing;
        }
        const panel = vscode.window.createWebviewPanel(DiagramPanel.viewType, 'SysML Live Diagram', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [vscode.Uri.joinPath(host.extensionUri, 'media')],
        });
        const created = new DiagramPanel(host, viewId, panel, true);
        created.revealAfterRender = reveal;
        DiagramPanel.live = created;
        return created;
    }

    static get activePanel(): DiagramPanel | undefined {
        return DiagramPanel.active;
    }

    /**
     * The editor's cursor was just moved by a click in a diagram: the live
     * diagram selects the element but stays on its view.
     */
    static get cursorMovedByDiagram(): boolean {
        return Date.now() - DiagramPanel.lastSourceJump < 1000;
    }

    /** The live diagram, if open. */
    static get livePanel(): DiagramPanel | undefined {
        return DiagramPanel.live;
    }

    /** Every open panel, the live diagram included. */
    static all(): DiagramPanel[] {
        const panels = [...DiagramPanel.panels.values()];
        return DiagramPanel.live ? [...panels, DiagramPanel.live] : panels;
    }

    private constructor(private readonly host: DiagramHost, viewId: string, private readonly panel: vscode.WebviewPanel, private isLive = false) {
        this.history = new NavigationHistory(viewId);
        panel.webview.html = this.html();
        panel.iconPath = vscode.Uri.joinPath(host.extensionUri, 'media', 'diagram-v2', 'diagram.svg');
        this.disposables.push(
            panel.onDidDispose(() => this.dispose()),
            panel.onDidChangeViewState(event => {
                if (event.webviewPanel.active) DiagramPanel.active = this;
                else if (DiagramPanel.active === this) DiagramPanel.active = undefined;
                if (event.webviewPanel.active) DiagramPanel.shownChanged.fire(this.viewId);
            }),
            panel.webview.onDidReceiveMessage((message: WebviewMessage) => this.onMessage(message)),
        );
        DiagramPanel.active = this;
    }

    /** Whether this is the live diagram, which follows the cursor. */
    get live(): boolean {
        return this.isLive;
    }

    /** The live diagram: show this view, then select the first of these elements it shows. */
    follow(viewId: string, elementIds: readonly string[]): void {
        if (viewId === this.viewId) {
            this.reveal(elementIds);
            return;
        }
        this.revealAfterRender = elementIds;
        this.move(() => this.history.navigate(viewId));
    }

    /**
     * Stop following the cursor: the live diagram becomes the ordinary panel
     * of its view (or, if that view already has one, that panel is shown and
     * this one closed). The next live diagram opens in a new panel.
     */
    lock(): void {
        if (!this.isLive) return;
        DiagramPanel.live = undefined;
        this.isLive = false;
        const existing = DiagramPanel.panels.get(this.viewId);
        if (existing) {
            existing.panel.reveal();
            this.dispose();
            return;
        }
        DiagramPanel.panels.set(this.viewId, this);
        void this.refresh(true);
    }

    /** The view shown. */
    get viewId(): string {
        return this.history.current;
    }

    /** The model index of the last render. */
    get model(): ModelIndex | undefined {
        return this.index;
    }

    /**
     * Show another view in this panel (drill-down). A view open in another
     * panel is revealed there instead.
     */
    navigate(viewId: string, reveal?: readonly string[]): void {
        if (viewId === this.viewId) {
            if (reveal) this.reveal(reveal);
            return;
        }
        // The live diagram goes wherever it is sent: it is not one of the panels kept per view.
        const other = this.isLive ? undefined : DiagramPanel.panels.get(viewId);
        if (other) {
            other.panel.reveal();
            if (reveal) other.reveal(reveal);
            return;
        }
        this.revealAfterRender = reveal;
        this.move(() => this.history.navigate(viewId));
    }

    goBack(): void {
        if (this.history.canGoBack) this.move(() => this.history.back());
    }

    goForward(): void {
        if (this.history.canGoForward) this.move(() => this.history.forward());
    }

    /** Change the shown view, keeping the panel registry keyed by view. */
    private move(step: () => void): void {
        if (this.isLive) {
            step();
            void this.refresh(false);
            if (DiagramPanel.active === this) DiagramPanel.shownChanged.fire(this.viewId);
            return;
        }
        DiagramPanel.panels.delete(this.viewId);
        step();
        // Another panel may have opened the view since it was left: keep one panel per view.
        const other = DiagramPanel.panels.get(this.viewId);
        if (other && other !== this) other.dispose();
        DiagramPanel.panels.set(this.viewId, this);
        void this.refresh(false);
        if (DiagramPanel.active === this) DiagramPanel.shownChanged.fire(this.viewId);
    }

    /** Re-render from the current workspace model. */
    async refresh(preserveView = true): Promise<void> {
        if (!this.ready) return;
        try {
            this.index = await this.host.model.load();
            const view = parseViewId(this.index, this.viewId);
            if (!view) {
                this.post({ type: 'status', message: 'This view no longer exists in the model.' });
                return;
            }
            this.panel.title = this.isLive ? `Live: ${panelTitle(view)}` : panelTitle(view);
            const settings = this.host.settings();
            const graph = buildDiagramGraph(this.index, view, { showInherited: settings.showInherited, maxRows: 0, actionBodies: settings.actionBodies });
            const file = this.host.layouts.fileFor(this.index, this.viewId);
            const positions = await this.host.layouts.positions(file, this.viewId);
            this.post({
                type: 'render', graph, preserveView, positions, movable: !!file,
                settings: { lineJumps: settings.lineJumps, snapGrid: settings.snapGrid },
            });
            this.post({ type: 'history', canGoBack: this.history.canGoBack, canGoForward: this.history.canGoForward });
            this.post({ type: 'breadcrumb', crumbs: breadcrumb(this.index, view).map(c => ({ label: c.label, ...(c.viewId ? { viewId: c.viewId } : {}) })) });
            this.post({ type: 'live', live: this.isLive });
            this.postLayoutHistory();
            if (this.revealAfterRender) this.post({ type: 'reveal', elementIds: this.revealAfterRender });
            this.revealAfterRender = undefined;
        } catch (error) {
            this.post({ type: 'status', message: error instanceof Error ? error.message : String(error) });
        }
    }

    async applyStyles(): Promise<void> {
        if (!this.ready) return;
        const styles = await this.host.styles();
        this.post({ type: 'styles', css: styles.css, themeClass: styles.themeClass });
    }

    /** The layout file this view's positions are kept in. */
    get layoutFile(): vscode.Uri | undefined {
        return this.index ? this.host.layouts.fileFor(this.index, this.viewId) : undefined;
    }

    /** Forget the positions placed by hand in this view, or of one node, and lay it out again. */
    async resetLayout(nodeId?: string): Promise<void> {
        await this.changeLayout(current => (nodeId && current ? withoutNode(current, nodeId) : undefined));
    }

    /** Hide nodes or edges from this view (kept in its layout file). */
    async hide(ids: readonly string[]): Promise<void> {
        if (ids.length) await this.changeLayout(current => withHidden(current, ids));
    }

    /** Show what was hidden from this view again. */
    async showHidden(): Promise<void> {
        await this.changeLayout(current => withHidden(current, 'none'));
    }

    /** An edge's route, or a label, back to where the layout puts it. */
    async unpin(target: { edgeId?: string; labelKey?: string }): Promise<void> {
        await this.changeLayout(current => {
            if (!current) return current;
            const edges = { ...current.edges };
            const labels = { ...current.labels };
            if (target.edgeId) delete edges[target.edgeId];
            if (target.labelKey) delete labels[target.labelKey];
            return { ...current, edges, labels };
        });
    }

    /** Arrange the nodes selected in the diagram. */
    arrange(action: ArrangeAction): void {
        this.post({ type: 'arrange', action });
    }

    /** Undo the last layout edit of this view (kept while the panel is open). */
    async undoLayout(): Promise<void> {
        await this.stepLayout('undo');
    }

    async redoLayout(): Promise<void> {
        await this.stepLayout('redo');
    }

    private layoutHistoryOf(viewId: string): { undo: (ViewPositions | undefined)[]; redo: (ViewPositions | undefined)[] } {
        let history = this.layoutHistories.get(viewId);
        if (!history) {
            history = { undo: [], redo: [] };
            this.layoutHistories.set(viewId, history);
        }
        return history;
    }

    /**
     * Save a change to this view's layout, remembering what it replaced for
     * Undo. `render`: draw it (unless the webview already did).
     */
    private async changeLayout(next: (current: ViewPositions | undefined) => ViewPositions | undefined, render = true): Promise<void> {
        const file = this.layoutFile;
        if (!file) return;
        const current = await this.host.layouts.positions(file, this.viewId);
        const history = this.layoutHistoryOf(this.viewId);
        history.undo.push(current);
        if (history.undo.length > 100) history.undo.shift();
        history.redo = [];
        await this.host.layouts.save(file, this.viewId, next(current));
        if (render) await this.refresh(true);
        this.postLayoutHistory();
    }

    private async stepLayout(direction: 'undo' | 'redo'): Promise<void> {
        const file = this.layoutFile;
        const history = this.layoutHistoryOf(this.viewId);
        const from = direction === 'undo' ? history.undo : history.redo;
        const to = direction === 'undo' ? history.redo : history.undo;
        if (!file || !from.length) return;
        to.push(await this.host.layouts.positions(file, this.viewId));
        await this.host.layouts.save(file, this.viewId, from.pop());
        await this.refresh(true);
        this.postLayoutHistory();
    }

    private postLayoutHistory(): void {
        const history = this.layoutHistoryOf(this.viewId);
        this.post({ type: 'layoutHistory', canUndo: history.undo.length > 0, canRedo: history.redo.length > 0 });
    }

    /**
     * Open an element's diagram: its definition's, its own, or the one a
     * double-click prefers. In this panel, or a new one.
     */
    openFor(elementId: string, which: 'preferred' | 'definition' | 'usage', newTab = false): void {
        const element = this.index?.get(elementId);
        if (!element || !this.index) return;
        const targets = drillTargets(this.index, element);
        const view = targets[which];
        if (!view || view.id === this.viewId) return;
        if (newTab) DiagramPanel.open(this.host, view.id, vscode.ViewColumn.Active);
        else this.navigate(view.id);
    }

    /** Where a definition is used: pick one to open the diagram it appears in, with it selected. */
    async showUsages(elementId: string): Promise<void> {
        const index = this.index;
        const element = index?.get(elementId);
        if (!index || !element) return;
        const definition = element.isDefinition ? element : definitionOf(index, element) ?? element;
        const usages = usagesOf(index, definition);
        if (!usages.length) {
            vscode.window.showInformationMessage(`${shortLabel(definition)} is not used anywhere in the model.`);
            return;
        }
        const picked = await vscode.window.showQuickPick(usages.map(usage => ({
            label: `${shortLabel(usage)} : ${shortLabel(definition)}`,
            description: index.owner(usage)?.id ?? '',
            detail: usage.kind,
            usage,
        })), { placeHolder: `Where ${shortLabel(definition)} is used` });
        if (!picked) return;
        // The diagram the usage appears in: its owner's standard view, else its own.
        const owner = index.owner(picked.usage);
        const view = (owner && automaticView(index, owner)) ?? automaticView(index, picked.usage);
        if (!view) return;
        this.navigate(view.id, [picked.usage.id]);
    }

    requestExport(format: 'svg' | 'png'): void {
        if (this.ready) this.post({ type: 'export', format });
        else this.pendingExport = format;
    }

    /** Select the first of these elements that the diagram shows. */
    reveal(elementIds: readonly string[]): void {
        if (this.ready) this.post({ type: 'reveal', elementIds });
    }

    /** Select the first of these elements the view shows: now if drawn, else once drawn. */
    revealAfterRenderOf(elementIds: readonly string[]): void {
        if (this.ready && this.index) this.reveal(elementIds);
        else this.revealAfterRender = elementIds;
    }

    dispose(): void {
        if (DiagramPanel.panels.get(this.viewId) === this) DiagramPanel.panels.delete(this.viewId);
        if (DiagramPanel.live === this) DiagramPanel.live = undefined;
        if (DiagramPanel.active === this) DiagramPanel.active = undefined;
        while (this.disposables.length) this.disposables.pop()?.dispose();
        this.panel.dispose();
    }

    private post(message: HostMessage): void {
        void this.panel.webview.postMessage(message);
    }

    private async onMessage(message: WebviewMessage): Promise<void> {
        switch (message.type) {
            case 'ready':
                this.ready = true;
                await this.applyStyles();
                await this.refresh(false);
                if (this.pendingExport) this.requestExport(this.pendingExport);
                this.pendingExport = undefined;
                break;
            case 'openElement':
                await this.openSource(message.elementId);
                break;
            case 'drillDown':
                // The definition's diagram when the usage only calls it, else the usage's (views/decomposition.ts).
                this.openFor(message.elementId, 'preferred', message.newTab);
                break;
            case 'openView':
                if (message.newTab) DiagramPanel.open(this.host, message.viewId, vscode.ViewColumn.Active);
                else this.navigate(message.viewId);
                break;
            case 'back':
                this.goBack();
                break;
            case 'forward':
                this.goForward();
                break;
            case 'exported':
                await this.save(message.format, message.data);
                break;
            case 'error':
                this.host.log(`Diagram ${this.viewId}: ${message.message}`);
                break;
            case 'rendered':
                break;
            case 'savePositions':
                await this.changeLayout(() => message.positions, false);
                break;
            case 'resetLayout':
                await this.resetLayout(message.nodeId);
                break;
            case 'undoLayout':
                await this.undoLayout();
                break;
            case 'redoLayout':
                await this.redoLayout();
                break;
            case 'showHidden':
                await this.showHidden();
                break;
            case 'lockLive':
                this.lock();
                break;
        }
    }

    private async openSource(elementId: string): Promise<void> {
        const element = this.index?.get(elementId);
        if (!element?.uri || !element.range) return;
        const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(element.uri));
        const start = new vscode.Position(element.range.start.line, element.range.start.character);
        const visible = vscode.window.visibleTextEditors.find(editor => editor.document.uri.toString() === element.uri);
        DiagramPanel.lastSourceJump = Date.now();
        await vscode.window.showTextDocument(document, {
            viewColumn: visible?.viewColumn ?? vscode.ViewColumn.One,
            preserveFocus: true,
            selection: new vscode.Range(start, start),
        });
    }

    private async save(format: 'svg' | 'png', data: string): Promise<void> {
        const base = this.panel.title.replace(/[\\/:*?"<>|]+/g, '_');
        const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
        const target = await vscode.window.showSaveDialog({
            defaultUri: folder ? vscode.Uri.joinPath(folder, `${base}.${format}`) : undefined,
            filters: format === 'svg' ? { 'SVG image': ['svg'] } : { 'PNG image': ['png'] },
        });
        if (!target) return;
        const bytes = format === 'svg'
            ? new globalThis.TextEncoder().encode(data)
            : base64ToBytes(data.replace(/^data:image\/png;base64,/, ''));
        await vscode.workspace.fs.writeFile(target, bytes);
        vscode.window.showInformationMessage(`Diagram exported to ${vscode.workspace.asRelativePath(target)}`);
    }

    private html(): string {
        const webview = this.panel.webview;
        const media = (...path: string[]): string => webview.asWebviewUri(vscode.Uri.joinPath(this.host.extensionUri, 'media', ...path)).toString();
        return webviewHtml({
            nonce: createNonce(),
            cspSource: webview.cspSource,
            elkScript: media('vendor', 'elk.bundled.js'),
            rendererScript: media('diagram-v2', 'renderer.js'),
        });
    }
}

export function panelTitle(view: ViewSpec): string {
    return view.automatic ? `${view.name} [${VIEW_KIND_TITLES[view.kind].replace(/View$/, ' View')}]` : view.name;
}

function base64ToBytes(base64: string): Uint8Array {
    const binary = globalThis.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}
