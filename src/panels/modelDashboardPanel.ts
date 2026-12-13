/**
 * Model Metrics panel (ModelDashboardPanel) — a webview showing model-wide metrics and
 * a breakdown of the current SysML document.
 *
 * Displays:
 * - Resolution coverage (typed vs un-typed elements)
 * - Elements-by-kind bar chart (pure CSS, no external deps)
 * - Specialization depth overview
 * - Parse performance
 *
 * Data source: `stats` + `resolvedTypes` from `sysml/model`.
 */

import * as vscode from 'vscode';
import { isModelDocument } from '../modelLanguage';
import { LspModelProvider } from '../providers/lspModelProvider';
import type { ResolvedTypeDTO } from '../providers/sysmlModelTypes';
import { checkCancelled, checkFileBudgets, withModelProgress } from '../resourceLimits';

interface ComplexityData {
    complexityIndex: number;
    rating: string;
    definitions: number;
    usages: number;
    maxDepth: number;
    couplingCount: number;
    unusedDefinitions: number;
    documentationCoverage: number;
    avgChildrenPerDef?: number;
    hotspots?: { qualifiedName: string | null; kind: string; childCount: number; depth: number; typeRefs: number; hasDoc: boolean; score: number }[];
}

interface DashboardData {
    stats: {
        totalElements: number;
        resolvedElements: number;
        unresolvedElements: number;
        parseTimeMs: number;
        modelBuildTimeMs: number;
        complexity?: ComplexityData;
    };
    resolvedTypes: Record<string, ResolvedTypeDTO>;
    fileName: string;
    fileUri: string;
    diagnosticErrors: number;
    diagnosticWarnings: number;
}

interface DashboardTargetOption {
    value: string;
    label: string;
}

type DashboardTargetMode = 'file' | 'semantic';

export class ModelDashboardPanel {
    public static currentPanel: ModelDashboardPanel | undefined;

    private readonly _panel: vscode.WebviewPanel;
    private readonly _disposables: vscode.Disposable[] = [];
    private _lspModelProvider: LspModelProvider | undefined;
    /** Cached dashboard data for instant re-renders. */
    private _lastData: DashboardData | undefined;
    /** Cache key for last successful model fetch: `${uri}|${documentVersion}`. */
    private _lastDataKey: string | undefined;
    /** Prevent duplicate concurrent refreshes from triggering parallel LSP calls. */
    private _refreshInFlight: Promise<void> | undefined;
    /** True while dashboard is refreshing data in the background. */
    private _isUpdating = false;
    /** Explicit document URI, used when no text editor is active (e.g. opened from visualizer). */
    private _documentUri: vscode.Uri | undefined;
    /** Debounces rapid change/save/fs events into a single refresh. */
    private _refreshTimer: ReturnType<typeof setTimeout> | undefined;
    /** Workspace-mode dropdown options (files/packages). */
    private _targetOptions: DashboardTargetOption[] = [];
    /** Workspace-mode file options. */
    private _fileOptions: DashboardTargetOption[] = [];
    /** Workspace-mode semantic/package options. */
    private _semanticOptions: DashboardTargetOption[] = [];
    /** Package name -> source file URIs that contain the package. */
    private _packageSources = new Map<string, string[]>();
    /** Whether dropdown options should be recomputed. */
    private _targetOptionsDirty = true;
    /** Current target mode, matching model explorer concepts. */
    private _targetMode: DashboardTargetMode = 'semantic';
    /** Optional selected package label for workspace package selection. */
    private _selectedPackageName: string | undefined;
    /** The shared UI stylesheet (media/ui/sysml-ui.css), as a webview URI. */
    private _stylesheet = '';

    private constructor(
        panel: vscode.WebviewPanel,
        lspModelProvider: LspModelProvider | undefined,
        documentUri?: vscode.Uri,
        packageName?: string,
    ) {
        this._panel = panel;
        this._lspModelProvider = lspModelProvider;
        this._documentUri = documentUri;
        this._selectedPackageName = packageName;
        if (packageName) {
            this._targetMode = 'semantic';
        }
        this._panel.onDidDispose(() => this.dispose(), null, this._disposables);
        this._panel.webview.onDidReceiveMessage(
            (message: unknown) => {
                if (!message || typeof message !== 'object') {
                    return;
                }
                const msg = message as { command?: string; value?: unknown };
                if (msg.command === 'selectDashboardTarget' && typeof msg.value === 'string') {
                    void this._handleTargetSelection(msg.value);
                } else if (msg.command === 'setDashboardTargetMode' && typeof msg.value === 'string') {
                    void this._handleTargetModeSelection(msg.value);
                }
            },
            null,
            this._disposables,
        );
    }

    /** Create or reveal the Model Metrics panel. */
    static async createOrShow(
        extensionUri: vscode.Uri,
        lspModelProvider: LspModelProvider | undefined,
        documentUri?: vscode.Uri,
        packageName?: string,
    ): Promise<ModelDashboardPanel> {
        if (ModelDashboardPanel.currentPanel) {
            ModelDashboardPanel.currentPanel._panel.reveal(vscode.ViewColumn.Active);
            ModelDashboardPanel.currentPanel._lspModelProvider = lspModelProvider;
            if (documentUri) {
                ModelDashboardPanel.currentPanel._documentUri = documentUri;
            }
            if (packageName) {
                ModelDashboardPanel.currentPanel._selectedPackageName = packageName;
                ModelDashboardPanel.currentPanel._targetMode = 'semantic';
            }
            // Show cached data instantly, then refresh in background
            if (ModelDashboardPanel.currentPanel._lastData) {
                ModelDashboardPanel.currentPanel._panel.webview.html =
                    ModelDashboardPanel.currentPanel._buildHtml(ModelDashboardPanel.currentPanel._lastData);
            }
            await ModelDashboardPanel.currentPanel._refresh();
            return ModelDashboardPanel.currentPanel;
        }

        const panel = vscode.window.createWebviewPanel(
            'sysmlModelDashboard',
            'SysML Model Metrics',
            vscode.ViewColumn.Active,
            { enableScripts: true, enableCommandUris: true, localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')] },
        );

        const dashboard = new ModelDashboardPanel(panel, lspModelProvider, documentUri, packageName);
        dashboard._stylesheet = String(panel.webview.asWebviewUri?.(vscode.Uri.joinPath(extensionUri, 'media', 'ui', 'sysml-ui.css')) ?? '');
        ModelDashboardPanel.currentPanel = dashboard;
        // Show a loading skeleton immediately so the panel isn't blank
        dashboard._panel.webview.html = dashboard._loadingHtml();
        await dashboard._refresh();
        return dashboard;
    }

    /** Update the LSP model provider. */
    setLspModelProvider(provider: LspModelProvider | undefined): void {
        this._lspModelProvider = provider;
    }

    /** Refresh dashboard with latest data. */
    async refresh(): Promise<void> {
        await this._refresh();
    }

    /**
     * Notify dashboard that a SysML file changed.
     * If the changed file is the file currently shown by the dashboard,
     * schedule a debounced refresh.
     */
    notifyFileChanged(uri: vscode.Uri): void {
        const inWorkspaceMode = !!vscode.workspace.workspaceFile;
        const affectsCurrentTarget = this._isCurrentDashboardUri(uri);

        if (!affectsCurrentTarget && !inWorkspaceMode) {
            return;
        }

        if (inWorkspaceMode) {
            // Keep dropdown entries fresh when workspace files/packages change.
            this._targetOptionsDirty = true;
        }
        // Invalidate version-key cache so the next refresh re-queries model data.
        this._lastDataKey = undefined;

        if (this._refreshTimer) {
            clearTimeout(this._refreshTimer);
        }

        this._refreshTimer = setTimeout(() => {
            this._refreshTimer = undefined;
            void this._refresh();
        }, 300);
    }

    dispose(): void {
        ModelDashboardPanel.currentPanel = undefined;
        if (this._refreshTimer) {
            clearTimeout(this._refreshTimer);
            this._refreshTimer = undefined;
        }
        this._panel.dispose();
        for (const d of this._disposables) {
            d.dispose();
        }
    }

    // ─── Private ───────────────────────────────────────────────────

    private async _refresh(): Promise<void> {
        if (this._refreshInFlight) {
            await this._refreshInFlight;
            return;
        }

        this._setUpdating(true);

        this._refreshInFlight = withModelProgress('Loading SysML dashboard', async (_progress, token) => this._refreshCore(token));
        try {
            await this._refreshInFlight;
        } catch (error) {
            this._showEmpty(error instanceof vscode.CancellationError
                ? 'Dashboard loading cancelled.' : `Failed to fetch model data from LSP server: ${String(error)}`);
        } finally {
            this._refreshInFlight = undefined;
            this._setUpdating(false);
        }
    }

    private _setUpdating(isUpdating: boolean): void {
        if (this._isUpdating === isUpdating) {
            return;
        }
        this._isUpdating = isUpdating;
        if (this._lastData) {
            this._panel.webview.html = this._buildHtml(this._lastData);
        }
    }

    private async _refreshCore(token?: vscode.CancellationToken): Promise<void> {
        if (!this._lspModelProvider) {
            this._lastDataKey = undefined;
            this._showEmpty(
                'Model Metrics requires an LSP model provider',
            );
            return;
        }

        const editor = vscode.window.activeTextEditor;
        let uri: string;
        let fileName: string;
        let diagnosticUri: vscode.Uri;
        let documentVersion = -1; // eslint-disable-line no-useless-assignment -- default for fallthrough

        if (editor && isModelDocument(editor.document)) {
            uri = editor.document.uri.toString();
            fileName = editor.document.fileName.split('/').pop() ?? 'unknown';
            diagnosticUri = editor.document.uri;
            documentVersion = editor.document.version;
            if (!this._documentUri) {
                this._documentUri = editor.document.uri;
            }
        } else if (this._documentUri) {
            uri = this._documentUri.toString();
            fileName = this._documentUri.path.split('/').pop() ?? 'unknown';
            diagnosticUri = this._documentUri;
            const openDoc = vscode.workspace.textDocuments?.find(d => d.uri.toString() === uri);
            documentVersion = openDoc?.version ?? -1;
        } else {
            this._lastDataKey = undefined;
            this._showEmpty('Open a SysML file to see the dashboard');
            return;
        }

        await this._refreshTargetOptions(uri, token);
        checkCancelled(token);

        if (this._targetMode === 'semantic' && this._selectedPackageName) {
            const sourceUris = this._packageSources.get(this._selectedPackageName);
            const semanticUri = sourceUris && sourceUris.length > 0 ? sourceUris[0] : undefined;
            if (semanticUri) {
                uri = semanticUri;
                diagnosticUri = vscode.Uri.parse(semanticUri);
                fileName = diagnosticUri.path.split('/').pop() ?? 'unknown';
                const openDoc = vscode.workspace.textDocuments?.find(d => d.uri.toString() === semanticUri);
                documentVersion = openDoc?.version ?? -1;
                this._documentUri = diagnosticUri;
            }
        }

        if (documentVersion < 0) {
            const document = await vscode.workspace.openTextDocument(diagnosticUri);
            checkCancelled(token);
            documentVersion = document.version;
        }

        const dataKey = documentVersion >= 0 ? `${uri}|${documentVersion}` : undefined;
        if (this._lastData && dataKey && dataKey === this._lastDataKey) {
            const { diagnosticErrors, diagnosticWarnings } = this._countDiagnostics(diagnosticUri);
            if (this._lastData.diagnosticErrors !== diagnosticErrors || this._lastData.diagnosticWarnings !== diagnosticWarnings) {
                this._lastData = {
                    ...this._lastData,
                    diagnosticErrors,
                    diagnosticWarnings,
                    fileName,
                };
            }
            this._panel.webview.html = this._buildHtml(this._lastData);
            return;
        }

        try {
            const result = await this._lspModelProvider.getModel(uri, ['resolvedTypes'], token);
            checkCancelled(token);
            if (result.version < 0 || !result.stats) {
                this._lastDataKey = undefined;
                this._showEmpty(
                    'Model data is not available yet. Refresh the dashboard after parsing completes.');
                return;
            }
            const rawStats = result.stats;
            const stats = {
                ...rawStats,
                complexity: rawStats.complexity as ComplexityData | undefined,
            };

            const { diagnosticErrors, diagnosticWarnings } = this._countDiagnostics(diagnosticUri);

            const data: DashboardData = {
                stats,
                resolvedTypes: result.resolvedTypes ?? {},
                fileName,
                fileUri: diagnosticUri.toString(),
                diagnosticErrors,
                diagnosticWarnings,
            };

            this._lastData = data;
            this._lastDataKey = dataKey;
            this._panel.webview.html = this._buildHtml(data);
        } catch (error) {
            this._showEmpty(error instanceof vscode.CancellationError
                ? 'Dashboard loading cancelled.' : `Failed to fetch model data from LSP server: ${String(error)}`);
        }
    }

    private _showEmpty(message: string): void {
        this._lastData = undefined;
        this._lastDataKey = undefined;
        this._panel.webview.html = this._emptyHtml(message);
    }

    private async _refreshTargetOptions(currentUri: string, token?: vscode.CancellationToken): Promise<void> {
        if (!vscode.workspace.workspaceFile) {
            this._targetOptions = [];
            this._fileOptions = [];
            this._semanticOptions = [];
            this._packageSources.clear();
            this._targetOptionsDirty = false;
            return;
        }

        if (!this._targetOptionsDirty && this._targetOptions.length > 0) {
            return;
        }

        const files = await vscode.workspace.findFiles(
            '**/*.{sysml,kerml}', '**/node_modules/**', undefined, token);
        await checkFileBudgets(files, token);
        const fileOptions: DashboardTargetOption[] = [];
        const packageSources = new Map<string, string[]>();

        for (const file of files) {
            checkCancelled(token);
            const fileUri = file.toString();
            const rel = vscode.workspace.asRelativePath(file, false);
            fileOptions.push({
                value: `file:${encodeURIComponent(fileUri)}`,
                label: rel,
            });

            const packageNames = await this._extractPackageNames(file);
            for (const pkg of packageNames) {
                const existing = packageSources.get(pkg) ?? [];
                if (!existing.includes(fileUri)) {
                    existing.push(fileUri);
                }
                packageSources.set(pkg, existing);
            }
        }

        const currentFileValue = `file:${encodeURIComponent(currentUri)}`;
        checkCancelled(token);
        if (!fileOptions.some(o => o.value === currentFileValue)) {
            fileOptions.unshift({
                value: currentFileValue,
                label: vscode.workspace.asRelativePath(vscode.Uri.parse(currentUri), false),
            });
        }

        const semanticOptions: DashboardTargetOption[] = [...packageSources.keys()]
            .sort((a, b) => a.localeCompare(b))
            .map(pkgName => {
                const occurrences = packageSources.get(pkgName)?.length ?? 0;
                const suffix = occurrences > 1 ? ` (${occurrences} files)` : '';
                return {
                    value: `pkg:${encodeURIComponent(pkgName)}`,
                    label: `${pkgName}${suffix}`,
                };
            });

        this._fileOptions = fileOptions;
        this._semanticOptions = semanticOptions;
        this._packageSources = packageSources;
        this._targetOptions = this._targetMode === 'semantic' ? this._semanticOptions : this._fileOptions;
        this._targetOptionsDirty = false;

        if (this._targetMode === 'semantic') {
            const selectedPackageName = this._selectedPackageName;
            if (selectedPackageName && !this._semanticOptions.some(o => o.value === this._toPackageOptionValue(selectedPackageName))) {
                this._selectedPackageName = undefined;
            }
            if (!this._selectedPackageName && this._semanticOptions.length > 0) {
                const first = this._semanticOptions[0].value;
                if (first.startsWith('pkg:')) {
                    this._selectedPackageName = decodeURIComponent(first.slice(4));
                }
            }
        }
    }

    private async _extractPackageNames(uri: vscode.Uri): Promise<string[]> {
        try {
            const existingDoc = vscode.workspace.textDocuments?.find(d => d.uri.toString() === uri.toString());
            const text = existingDoc ? existingDoc.getText()
                : new globalThis.TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
            const re = /\bpackage\s+([A-Za-z_][A-Za-z0-9_:]*)/g;
            const names = new Set<string>();
            let m: RegExpExecArray | null;
            while ((m = re.exec(text)) !== null) {
                names.add(m[1]);
            }
            return [...names];
        } catch {
            return [];
        }
    }

    private _toPackageOptionValue(packageName: string): string {
        return `pkg:${encodeURIComponent(packageName)}`;
    }

    private _selectedTargetValue(fileUri: string): string {
        if (this._targetMode === 'semantic') {
            const selectedPackageName = this._selectedPackageName;
            if (selectedPackageName) {
                const pkgValue = this._toPackageOptionValue(selectedPackageName);
                if (this._targetOptions.some(o => o.value === pkgValue)) {
                    return pkgValue;
                }
            }
            return this._targetOptions[0]?.value ?? '';
        }
        return `file:${encodeURIComponent(fileUri)}`;
    }

    private async _handleTargetSelection(value: string): Promise<void> {
        if (!value.startsWith('file:') && !value.startsWith('pkg:')) {
            return;
        }

        if (value.startsWith('file:')) {
            const encodedUri = value.slice(5);
            let decodedUri: string;
            try {
                decodedUri = decodeURIComponent(encodedUri);
            } catch {
                return;
            }
            this._selectedPackageName = undefined;
            this._targetMode = 'file';
            this._targetOptions = this._fileOptions;

            try {
                this._documentUri = vscode.Uri.parse(decodedUri);
            } catch {
                return;
            }
        } else {
            const encodedPkg = value.slice(4);
            try {
                this._selectedPackageName = decodeURIComponent(encodedPkg);
            } catch {
                this._selectedPackageName = undefined;
            }
            this._targetMode = 'semantic';
            this._targetOptions = this._semanticOptions;

            const sourceUris = this._selectedPackageName
                ? this._packageSources.get(this._selectedPackageName)
                : undefined;
            const firstSource = sourceUris && sourceUris.length > 0 ? sourceUris[0] : undefined;
            if (firstSource) {
                this._documentUri = vscode.Uri.parse(firstSource);
            }
        }

        this._lastDataKey = undefined;
        this._setUpdating(true);
        if (this._lastData) {
            this._panel.webview.html = this._buildHtml(this._lastData);
        }
        void this._refresh();
    }

    private async _handleTargetModeSelection(mode: string): Promise<void> {
        if (mode !== 'file' && mode !== 'semantic') {
            return;
        }

        const nextMode = mode as DashboardTargetMode;
        if (this._targetMode === nextMode && this._targetOptions.length > 0) {
            return;
        }

        this._targetMode = nextMode;
        this._targetOptions = this._targetMode === 'semantic' ? this._semanticOptions : this._fileOptions;

        if (this._targetMode === 'semantic') {
            if (!this._selectedPackageName && this._targetOptions.length > 0) {
                const first = this._targetOptions[0].value;
                if (first.startsWith('pkg:')) {
                    this._selectedPackageName = decodeURIComponent(first.slice(4));
                }
            }
            const sourceUris = this._selectedPackageName
                ? this._packageSources.get(this._selectedPackageName)
                : undefined;
            const firstSource = sourceUris && sourceUris.length > 0 ? sourceUris[0] : undefined;
            if (firstSource) {
                this._documentUri = vscode.Uri.parse(firstSource);
            }
        } else {
            this._selectedPackageName = undefined;
            const selectedFileValue = this._targetOptions[0]?.value;
            if (selectedFileValue && selectedFileValue.startsWith('file:')) {
                const decodedUri = decodeURIComponent(selectedFileValue.slice(5));
                this._documentUri = vscode.Uri.parse(decodedUri);
            }
        }

        this._lastDataKey = undefined;
        this._setUpdating(true);
        if (this._lastData) {
            this._panel.webview.html = this._buildHtml(this._lastData);
        }
        void this._refresh();
    }

    private _isCurrentDashboardUri(uri: vscode.Uri): boolean {
        const target = uri.toString();

        if (this._lastData?.fileUri) {
            return this._lastData.fileUri === target;
        }

        if (this._documentUri) {
            return this._documentUri.toString() === target;
        }

        const editor = vscode.window.activeTextEditor;
        return !!editor && isModelDocument(editor.document) && editor.document.uri.toString() === target;
    }

    private _countDiagnostics(uri: vscode.Uri): { diagnosticErrors: number; diagnosticWarnings: number } {
        let diagnosticErrors = 0;
        let diagnosticWarnings = 0;
        for (const d of vscode.languages.getDiagnostics(uri)) {
            if (d.severity === vscode.DiagnosticSeverity.Error) diagnosticErrors++;
            else if (d.severity === vscode.DiagnosticSeverity.Warning) diagnosticWarnings++;
        }
        return { diagnosticErrors, diagnosticWarnings };
    }

    /** Loading skeleton shown while the LSP request is in flight. */
    private _loadingHtml(): string {
        return `<!DOCTYPE html>
<html><head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-loading';">
<style>
body { font-family: var(--vscode-font-family, sans-serif); color: var(--vscode-foreground);
       background: var(--vscode-editor-background); padding: 20px; max-width: 800px; margin: 0 auto; }
h1 { font-size: 13px; font-weight: 600; margin-bottom: 4px; }
.subtitle { font-size: 12px; color: var(--vscode-descriptionForeground, #888); margin-bottom: 20px; }
@keyframes shimmer { 0% { background-position: -400px 0; } 100% { background-position: 400px 0; } }
.skeleton { border-radius: 0; margin-bottom: 12px;
  background: linear-gradient(90deg, var(--vscode-sideBarSectionHeader-background, #252526) 25%,
    var(--vscode-panel-border, #444) 50%, var(--vscode-sideBarSectionHeader-background, #252526) 75%);
  background-size: 800px 100%; animation: shimmer 1.5s infinite linear; }
.skel-card { height: 90px; }
.skel-bar  { height: 22px; }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 24px; }
</style></head><body>
<h1>Model Metrics</h1>
<div class="subtitle">Loading model data…</div>
<div class="cards">
  <div class="skeleton skel-card"></div>
  <div class="skeleton skel-card"></div>
  <div class="skeleton skel-card"></div>
  <div class="skeleton skel-card"></div>
</div>
<div class="skeleton skel-bar"></div>
<div class="skeleton skel-bar"></div>
<div class="skeleton skel-bar"></div>
<div class="skeleton skel-bar"></div>
<div class="skeleton skel-bar"></div>
</body></html>`;
    }

    private _emptyHtml(message: string): string {
        return `<!DOCTYPE html>
<html><head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-empty';">
<style>
body { font-family: var(--vscode-font-family, sans-serif); color: var(--vscode-foreground);
       background: var(--vscode-editor-background); padding: 40px; display: flex;
       align-items: center; justify-content: center; height: 80vh; }
p { opacity: 0.6; font-style: italic; text-align: center; font-size: 14px; }
</style></head><body><p>${this._esc(message)}</p></body></html>`;
    }

    private _buildHtml(data: DashboardData): string {
        const { stats, resolvedTypes, fileName, fileUri, diagnosticErrors, diagnosticWarnings } = data;
        const types = Object.values(resolvedTypes);

        // ── Elements by kind ──
        const kindCounts = new Map<string, number>();
        for (const t of types) {
            const kind = t.kind || 'unknown';
            kindCounts.set(kind, (kindCounts.get(kind) ?? 0) + 1);
        }
        const sortedKinds = [...kindCounts.entries()].sort((a, b) => b[1] - a[1]);
        const maxKindCount = sortedKinds.length > 0 ? sortedKinds[0][1] : 1;

        // ── Specialization depth ──
        const depthCounts = new Map<number, number>();
        let maxDepth = 0;
        for (const t of types) {
            const depth = t.specializationChain.length;
            if (depth > maxDepth) maxDepth = depth;
            depthCounts.set(depth, (depthCounts.get(depth) ?? 0) + 1);
        }

        // ── Library vs user types ──
        const libraryTypes = types.filter(t => t.isLibraryType).length;
        const userTypes = types.length - libraryTypes;

        // ── Feature stats ──
        let totalFeatures = 0;
        let derivedCount = 0;
        let readonlyCount = 0;
        let directedCount = 0;
        for (const t of types) {
            totalFeatures += t.features.length;
            for (const f of t.features) {
                if (f.isDerived) derivedCount++;
                if (f.isReadonly) readonlyCount++;
                if (f.direction) directedCount++;
            }
        }

        // ── Resolution coverage percentage ──
        const coveragePct = stats.totalElements > 0
            ? Math.round((stats.resolvedElements / stats.totalElements) * 100)
            : 0;

        // ── Complexity ──
        const cx = stats.complexity;

        // ── Health indicator ──
        const healthIcon = `<span class="health-dot health-dot--${diagnosticErrors > 0 ? 'error' : diagnosticWarnings > 0 ? 'warning' : 'ok'}" aria-hidden="true"></span>`;
        const healthText = diagnosticErrors > 0
            ? `${diagnosticErrors} error(s), ${diagnosticWarnings} warning(s)`
            : diagnosticWarnings > 0
                ? `${diagnosticWarnings} warning(s)`
                : 'No issues';
        const issueCount = diagnosticErrors + diagnosticWarnings;
        const issueLink = issueCount > 0
            ? `<a class="health-link" href="command:sysml.openProblemForUri?${encodeURIComponent(JSON.stringify([fileUri]))}">Go to issue</a>`
            : '';
        const selectedTargetValue = this._selectedTargetValue(fileUri);
        const workspaceSelectorHtml = this._targetOptions.length > 0
            ? `<select id="dashboard-target-select" class="target-select">${this._targetOptions.map(o =>
                `<option value="${this._esc(o.value)}"${o.value === selectedTargetValue ? ' selected' : ''}>${this._esc(o.label)}</option>`
            ).join('')}</select>`
            : this._esc(fileName);
        const modeSelectorHtml = vscode.workspace.workspaceFile
            ? `<div class="mode-toggle" role="group" aria-label="Dashboard target mode">
                <button id="dashboard-mode-file" class="mode-btn${this._targetMode === 'file' ? ' active' : ''}" type="button" title="By File" aria-label="File View" aria-pressed="${this._targetMode === 'file'}">
                    <svg class="mode-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                        <path d="M3 2.5h6l3 3v8H3z" fill="none" stroke="currentColor" stroke-width="1.2"/>
                        <path d="M9 2.5v3h3" fill="none" stroke="currentColor" stroke-width="1.2"/>
                    </svg>
                </button>
                <button id="dashboard-mode-semantic" class="mode-btn${this._targetMode === 'semantic' ? ' active' : ''}" type="button" title="Semantic Model" aria-label="Semantic View" aria-pressed="${this._targetMode === 'semantic'}">
                    <svg class="mode-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                        <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.2"/>
                        <path d="M5 6.25h6M5 8.25h4.75M5 10.25h6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
                    </svg>
                </button>
               </div>`
            : '';
        const updatingBadge = this._isUpdating
            ? '<span class="updating-badge"><span class="spinner" aria-hidden="true"></span> Updating...</span>'
            : '';
        const nonce = this._createNonce();

        return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${this._panel.webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
${this._stylesheet ? `<link rel="stylesheet" href="${this._stylesheet}">` : ''}
<style>
/* Model Metrics in the look of the diagrams (media/ui/sysml-ui.css): each
   section is a frame with a name tab, figures are nodes with a header band. */
body {
    --bg: var(--ui-bg, var(--vscode-editor-background));
    --fg: var(--ui-fg, var(--vscode-foreground));
    --border: var(--ui-line, var(--vscode-panel-border, #c8c8c8));
    --subtle: var(--ui-muted, var(--vscode-descriptionForeground, #777));
    --header-bg: var(--ui-header-structure, #e6ecf5);
    --accent: var(--ui-link, var(--vscode-textLink-foreground, #0060c0));
    --success: var(--ui-ok, #388a34);
    --warning: var(--ui-warning, #a86400);
    --error: var(--ui-error, #c42b1c);
    --node-line: var(--ui-node-line, #3a3a3a);
    --frame-line: var(--ui-frame-line, #6b6b6b);
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body, body.sysml-ui { font-family: var(--vscode-font-family, 'Segoe UI', sans-serif);
       font-size: var(--vscode-font-size, 13px); color: var(--fg);
       background: var(--bg); padding: 12px 20px 24px; line-height: 1.45; max-width: 880px; margin: 0 auto; }

h1 { display: inline-block; margin: 0 0 12px; padding: 4px 24px 4px 10px; font-size: 13px; font-weight: 600;
     border: 1px solid var(--frame-line); background: var(--ui-frame-tab-fill, #f0f2f5);
     clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 0 100%); }
.top-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
.subtitle { font-size: 12px; color: var(--subtle); display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.target-select { max-width: 460px; min-width: 220px; padding: 3px 6px; font-size: 12px;
    background: var(--vscode-input-background, transparent); color: var(--vscode-input-foreground, var(--fg));
    border: 1px solid var(--vscode-input-border, var(--border)); border-radius: 2px; }
.mode-toggle { display: inline-flex; align-items: center; border: 1px solid var(--border); border-radius: 2px; overflow: hidden; }
.mode-btn { appearance: none; border: 0; border-right: 1px solid var(--border); background: transparent; color: var(--subtle);
    min-width: 28px; height: 24px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 0; }
.mode-btn:last-child { border-right: 0; }
.mode-btn:hover { background: var(--ui-hover, rgba(0,0,0,.05)); color: var(--fg); }
.mode-btn.active { background: var(--header-bg); color: var(--fg); }
.mode-btn:focus-visible { outline: 1px solid var(--ui-focus, var(--accent)); outline-offset: -1px; }
.mode-icon { width: 15px; height: 15px; display: block; }
.updating-badge { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--border); border-radius: 9px;
    padding: 0 8px; font-size: 11px; color: var(--subtle); }
.spinner { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid var(--border); border-top-color: var(--accent);
    animation: dashspin 0.9s linear infinite; }
@keyframes dashspin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

/* ── Figures: nodes with a header band ── */
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; margin-bottom: 16px; }
.card, .feature-stat, .cx-metric { display: flex; flex-direction: column; border: 1px solid var(--node-line);
    background: var(--ui-node-fill, var(--bg)); }
.card-label, .feature-stat .lbl, .cx-metric .lbl { order: -1; padding: 2px 8px; background: var(--header-bg);
    color: var(--ui-node-muted, var(--subtle)); font-size: 11px; text-align: center; }
.card-value { padding: 6px 10px 0; font-size: 24px; font-weight: 600; text-align: center; font-variant-numeric: tabular-nums; }
.card-value span { color: var(--subtle); font-weight: 400; }
.card-detail { padding: 0 10px 8px; font-size: 11px; color: var(--subtle); text-align: center; }
.coverage-bar { height: 6px; margin: 0 10px 10px; background: var(--ui-surface, transparent); border: 1px solid var(--border); overflow: hidden; }
.coverage-fill { height: 100%; transition: width 0.3s; }

/* ── Sections: frames with a name tab (Table 25) ── */
.section { margin-bottom: 16px; border: 1px solid var(--frame-line); padding: 0 12px 12px; }
.section-title { display: inline-block; margin: 0 0 10px -12px; padding: 3px 22px 3px 10px; font-size: 12px; font-weight: 600;
    border-right: 1px solid var(--frame-line); border-bottom: 1px solid var(--frame-line); background: var(--ui-frame-tab-fill, #f0f2f5);
    clip-path: polygon(0 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%); }

/* ── Bar chart ── */
.bar-row, .depth-row { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.bar-label, .depth-label { width: 130px; font-size: 11px; text-align: right; flex-shrink: 0;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg); }
.bar-track { flex: 1; height: 14px; background: var(--ui-surface, transparent); border: 1px solid var(--border); overflow: hidden; position: relative; }
.bar-fill, .depth-bar { height: 100%; min-width: 2px; }
.bar-count, .depth-count { font-size: 11px; color: var(--subtle); width: 30px; flex-shrink: 0; font-variant-numeric: tabular-nums; }

/* ── Health ── */
.health { display: inline-flex; align-items: center; gap: 6px; padding: 1px 10px; border: 1px solid var(--border); border-radius: 9px; font-size: 12px; }
.health-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--success); }
.health-dot--warning { background: var(--warning); }
.health-dot--error { background: var(--error); }
.health-link { margin-left: 6px; color: var(--accent); text-decoration: none; }
.health-link:hover { text-decoration: underline; }

/* ── Feature summary ── */
.feature-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
.feature-stat .val { padding: 4px 8px 6px; font-size: 20px; font-weight: 600; text-align: center; }

/* ── Series colours: the element-category colours of the diagrams ── */
.c0, .c6 { background: var(--ui-series-1, #5677a8); }
.c1, .c7 { background: var(--ui-series-2, #a8844a); }
.c2, .c8 { background: var(--ui-series-3, #7f6aa3); }
.c3, .c9 { background: var(--ui-series-4, #5d8f5d); }
.c4 { background: var(--ui-series-5, #a85a5a); }
.c5 { background: var(--ui-series-6, #7a7a7a); }

/* ── Complexity gauge ── */
.gauge-container { display: flex; align-items: center; gap: 20px; }
.gauge { position: relative; width: 112px; height: 112px; flex: none; }
.gauge svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.gauge-bg { fill: none; stroke: var(--border); stroke-width: 8; }
.gauge-fill { fill: none; stroke-width: 8; stroke-linecap: butt; transition: stroke-dashoffset 0.5s; }
.gauge-text { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.gauge-score { font-size: 26px; font-weight: 600; }
.gauge-label { font-size: 11px; color: var(--subtle); }
.gauge-legend { flex: 1; }
.gauge-legend p { margin-bottom: 6px; font-size: 12px; line-height: 1.5; color: var(--subtle); }
.gauge-legend .rating-badge { display: inline-block; padding: 0 8px; border: 1px solid currentColor; border-radius: 9px;
    font-size: 11px; font-weight: 600; background: transparent !important; }

/* ── Complexity figures ── */
.cx-metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
.cx-metric .val { padding: 4px 8px 0; font-size: 20px; font-weight: 600; text-align: center; }
.cx-metric .desc { padding: 2px 8px 8px; font-size: 11px; color: var(--subtle); line-height: 1.4; }
.cx-metric .coverage-bar { margin: 0 8px 8px; }

/* ── Hotspots: a grid view's table ── */
.hotspot-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.hotspot-table th { text-align: left; padding: 3px 8px; background: var(--header-bg); color: var(--ui-node-text, var(--fg));
    font-weight: 600; border: 1px solid var(--border); }
.hotspot-table td { padding: 3px 8px; border: 1px solid var(--border); }
.hotspot-table tr:hover td { background: var(--ui-hover, rgba(0,0,0,.04)); }
.hotspot-rank { color: var(--subtle); font-variant-numeric: tabular-nums; }
.hotspot-score-bar { height: 100%; min-width: 2px; }
.hotspot-name { font-family: var(--vscode-editor-font-family, monospace); font-size: 11px; }
.doc-badge { display: inline-block; width: 8px; height: 8px; border-radius: 50%; }
.doc-yes { background: var(--success); }
.doc-no { background: var(--error); }
</style>
</head>
<body class="sysml-ui">

<h1>Model Metrics</h1>
<div class="top-row">
    <div class="subtitle">${modeSelectorHtml} ${workspaceSelectorHtml} ${updatingBadge}</div>
    <span class="health">${healthIcon} ${this._esc(healthText)}${issueLink}</span>
</div>

<!-- ── Summary cards ── -->
<div class="cards">
    <div class="card">
        <div class="card-label">Total Elements</div>
        <div class="card-value">${stats.totalElements}</div>
        <div class="card-detail">${userTypes} user / ${libraryTypes} library types</div>
    </div>
    <div class="card">
        <div class="card-label">Type Coverage</div>
        <div class="card-value">${coveragePct}%</div>
        <div class="card-detail">${stats.resolvedElements} typed / ${stats.unresolvedElements} un-typed</div>
        <div class="coverage-bar">
            <div class="coverage-fill" style="width: ${coveragePct}%; background: ${coveragePct >= 80 ? 'var(--success)' : coveragePct >= 50 ? 'var(--warning)' : 'var(--error)'}"></div>
        </div>
    </div>
    <div class="card">
        <div class="card-label">Parse Time</div>
        <div class="card-value">${stats.parseTimeMs}<span style="font-size:14px">ms</span></div>
        <div class="card-detail">${stats.parseTimeMs < 100 ? 'Fast' : stats.parseTimeMs < 500 ? 'Normal' : 'Slow'}</div>
    </div>
    <div class="card">
        <div class="card-label">Resolved Types</div>
        <div class="card-value">${types.length}</div>
        <div class="card-detail">Max depth: ${maxDepth}</div>
    </div>
</div>

<!-- ── Elements by kind ── -->
<div class="section">
    <div class="section-title">Elements by Kind</div>
    ${sortedKinds.length > 0 ? sortedKinds.map(([kind, count], i) => `
    <div class="bar-row">
        <div class="bar-label" title="${this._esc(kind)}">${this._esc(kind)}</div>
        <div class="bar-track">
            <div class="bar-fill c${i % 10}" style="width: ${Math.round((count / maxKindCount) * 100)}%"></div>
        </div>
        <div class="bar-count">${count}</div>
    </div>`).join('') : '<div style="color:var(--subtle); font-style:italic; padding:10px;">No resolved types</div>'}
</div>

<!-- ── Specialization depth ── -->
${maxDepth > 0 ? `
<div class="section">
    <div class="section-title">Specialization Depth</div>
    ${[...depthCounts.entries()].sort((a, b) => a[0] - b[0]).map(([depth, count]) => {
        const maxCount = Math.max(...depthCounts.values());
        return `
    <div class="depth-row">
        <div class="depth-label">depth ${depth}</div>
        <div class="bar-track">
            <div class="depth-bar c${depth % 10}" style="width: ${Math.round((count / maxCount) * 100)}%"></div>
        </div>
        <div class="depth-count">${count}</div>
    </div>`;
    }).join('')}
</div>` : ''}

<!-- ── Feature summary ── -->
${totalFeatures > 0 ? `
<div class="section">
    <div class="section-title">Feature Summary</div>
    <div class="feature-grid">
        <div class="feature-stat"><div class="val">${totalFeatures}</div><div class="lbl">Total</div></div>
        <div class="feature-stat"><div class="val">${directedCount}</div><div class="lbl">Directed</div></div>
        <div class="feature-stat"><div class="val">${derivedCount}</div><div class="lbl">Derived</div></div>
        <div class="feature-stat"><div class="val">${readonlyCount}</div><div class="lbl">Readonly</div></div>
    </div>
</div>` : ''}

${this._buildComplexityHtml(cx)}

<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const modeFileBtn = document.getElementById('dashboard-mode-file');
const modeSemanticBtn = document.getElementById('dashboard-mode-semantic');
const targetSelect = document.getElementById('dashboard-target-select');
if (modeFileBtn) {
    modeFileBtn.addEventListener('click', () => {
        vscode.postMessage({ command: 'setDashboardTargetMode', value: 'file' });
    });
}
if (modeSemanticBtn) {
    modeSemanticBtn.addEventListener('click', () => {
        vscode.postMessage({ command: 'setDashboardTargetMode', value: 'semantic' });
    });
}
if (targetSelect) {
    targetSelect.addEventListener('change', (event) => {
        const value = event && event.target && typeof event.target.value === 'string'
            ? event.target.value
            : '';
        if (value) {
            vscode.postMessage({ command: 'selectDashboardTarget', value });
        }
    });
}
</script>

</body>
</html>`;
    }

    private _createNonce(): string {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        let value = '';
        for (let i = 0; i < 16; i++) {
            value += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return value;
    }

    private _buildComplexityHtml(cx: ComplexityData | undefined): string {
        if (!cx) {
            return `
<div class="section">
    <div class="section-title">Model Complexity Index</div>
    <div style="color:var(--subtle); font-style:italic; padding:10px;">
        Complexity data not available — update the LSP server to enable this feature.
    </div>
</div>`;
        }

        // Gauge arc
        const radius = 48;
        const circumference = 2 * Math.PI * radius;
        const offset = circumference - (cx.complexityIndex / 100) * circumference;
        const gaugeColor = cx.complexityIndex <= 10 ? 'var(--success)'
            : cx.complexityIndex <= 25 ? 'var(--ui-series-1, #5677a8)'
            : cx.complexityIndex <= 50 ? 'var(--warning)'
            : cx.complexityIndex <= 75 ? 'var(--ui-series-5, #a85a5a)'
            : 'var(--error)';
        const ratingBadgeColor = gaugeColor;

        // Doc coverage bar color
        const docColor = cx.documentationCoverage >= 80 ? 'var(--success)'
            : cx.documentationCoverage >= 50 ? 'var(--warning)'
            : 'var(--error)';

        // Hotspots (top 8)
        const hotspots = (cx.hotspots ?? []).slice(0, 8);
        const maxHotspotScore = hotspots.length > 0 ? Math.max(hotspots[0].score, 1) : 1;

        return `
<!-- ── Model Complexity Index ── -->
<div class="section">
    <div class="section-title">Model Complexity Index</div>
    <div class="gauge-container">
        <div class="gauge">
            <svg viewBox="0 0 120 120">
                <circle class="gauge-bg" cx="60" cy="60" r="${radius}" />
                <circle class="gauge-fill" cx="60" cy="60" r="${radius}"
                    stroke="${gaugeColor}"
                    stroke-dasharray="${circumference}"
                    stroke-dashoffset="${offset}" />
            </svg>
            <div class="gauge-text">
                <div class="gauge-score">${cx.complexityIndex}</div>
                <div class="gauge-label">/ 100</div>
            </div>
        </div>
        <div class="gauge-legend">
            <p>
                <span class="rating-badge" style="color: ${ratingBadgeColor};">
                    ${this._esc(cx.rating)}
                </span>
            </p>
            <p>
                The <strong>Model Complexity Index (MCI)</strong> is a weighted score
                from 0 (trivial) to 100 (very complex). It combines model size,
                nesting depth, inter-definition coupling, fan-out, and documentation
                coverage into a single number — similar to cyclomatic complexity for
                code, but adapted for structural SysML models.
            </p>
        </div>
    </div>
</div>

<!-- ── Complexity Metrics ── -->
<div class="section">
    <div class="section-title">Complexity Breakdown</div>
    <div class="cx-metrics">
        <div class="cx-metric">
            <div class="val">${cx.definitions}</div>
            <div class="lbl">Definitions</div>
            <div class="desc">Reusable type definitions (part&nbsp;def, action&nbsp;def, etc.)
                — the building blocks of the model.</div>
        </div>
        <div class="cx-metric">
            <div class="val">${cx.usages}</div>
            <div class="lbl">Usages</div>
            <div class="desc">Instances and references that materialise definitions
                (parts, attributes, ports, etc.).</div>
        </div>
        <div class="cx-metric">
            <div class="val">${cx.maxDepth}</div>
            <div class="lbl">Max Depth</div>
            <div class="desc">Deepest package → definition → usage nesting chain.
                High depth can make models harder to navigate.</div>
        </div>
        <div class="cx-metric">
            <div class="val">${cx.couplingCount}</div>
            <div class="lbl">Coupling</div>
            <div class="desc">Cross-definition type references. High coupling means
                definitions are tightly interconnected — changes propagate widely.</div>
        </div>
        <div class="cx-metric">
            <div class="val">${cx.unusedDefinitions}</div>
            <div class="lbl">Unused Defs</div>
            <div class="desc">Definitions never referenced by any usage — potential
                dead model elements that may be candidates for removal.</div>
        </div>
        <div class="cx-metric">
            <div class="val">${cx.documentationCoverage}%</div>
            <div class="lbl">Doc Coverage</div>
            <div class="desc">Percentage of definitions with a <code>doc</code> comment.
                Good documentation improves model maintainability.</div>
            <div class="coverage-bar">
                <div class="coverage-fill" style="width: ${cx.documentationCoverage}%; background: ${docColor}"></div>
            </div>
        </div>
    </div>
</div>

${hotspots.length > 0 ? `
<!-- ── Complexity Hotspots ── -->
<div class="section">
    <div class="section-title">Complexity Hotspots</div>
    <p style="font-size: 12px; color: var(--subtle); margin-bottom: 12px;">
        Definitions ranked by per-element complexity score. Score combines child
        count (fan-out), nesting depth, type reference density, and documentation
        status. Focus review effort on the highest-scoring elements.
    </p>
    <table class="hotspot-table">
        <thead>
            <tr>
                <th style="width: 30px;">#</th>
                <th>Definition</th>
                <th style="width: 80px;">Kind</th>
                <th style="width: 60px;">Children</th>
                <th style="width: 60px;">Type Refs</th>
                <th style="width: 40px;">Doc</th>
                <th style="width: 120px;">Score</th>
            </tr>
        </thead>
        <tbody>
            ${hotspots.map((h, i) => {
                const scoreColor = h.score <= 20 ? 'var(--success)'
                    : h.score <= 50 ? 'var(--warning)' : 'var(--error)';
                const hotspotName = h.qualifiedName ?? `(anonymous ${h.kind})`;
                return `
            <tr>
                <td class="hotspot-rank">${i + 1}</td>
                <td class="hotspot-name" title="${this._esc(hotspotName)}">${this._esc(hotspotName)}</td>
                <td style="color: var(--subtle);">${this._esc(h.kind)}</td>
                <td style="text-align: center;">${h.childCount}</td>
                <td style="text-align: center;">${h.typeRefs}</td>
                <td style="text-align: center;"><span class="doc-badge ${h.hasDoc ? 'doc-yes' : 'doc-no'}" title="${h.hasDoc ? 'Documented' : 'No documentation'}"></span></td>
                <td>
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <div class="bar-track" style="height: 6px;">
                            <div class="hotspot-score-bar" style="width: ${Math.round((h.score / maxHotspotScore) * 100)}%; background: ${scoreColor};"></div>
                        </div>
                        <span style="font-size: 11px; color: var(--subtle); width: 24px;">${h.score}</span>
                    </div>
                </td>
            </tr>`;
            }).join('')}
        </tbody>
    </table>
</div>` : ''}

<!-- ── Scoring Guide ── -->
<div class="section">
    <div class="section-title">How the Score is Calculated</div>
    <div style="font-size: 12px; color: var(--subtle); line-height: 1.7;">
        <p>The MCI combines five normalised sub-metrics with these weights:</p>
        <table style="margin: 8px 0; border-collapse: collapse; width: 100%;">
            <tr>
                <td style="padding: 4px 8px; border-bottom: 1px solid var(--border); width: 55%;"><strong>Size</strong> — log-scaled element count</td>
                <td style="padding: 4px 8px; border-bottom: 1px solid var(--border); text-align: right;">25%</td>
            </tr>
            <tr>
                <td style="padding: 4px 8px; border-bottom: 1px solid var(--border);"><strong>Depth</strong> — maximum nesting level</td>
                <td style="padding: 4px 8px; border-bottom: 1px solid var(--border); text-align: right;">20%</td>
            </tr>
            <tr>
                <td style="padding: 4px 8px; border-bottom: 1px solid var(--border);"><strong>Coupling</strong> — type references per definition</td>
                <td style="padding: 4px 8px; border-bottom: 1px solid var(--border); text-align: right;">25%</td>
            </tr>
            <tr>
                <td style="padding: 4px 8px; border-bottom: 1px solid var(--border);"><strong>Fan-out</strong> — avg children per definition</td>
                <td style="padding: 4px 8px; border-bottom: 1px solid var(--border); text-align: right;">20%</td>
            </tr>
            <tr>
                <td style="padding: 4px 8px; border-bottom: 1px solid var(--border);"><strong>Doc Debt</strong> — inverse documentation coverage</td>
                <td style="padding: 4px 8px; border-bottom: 1px solid var(--border); text-align: right;">10%</td>
            </tr>
        </table>
        <p style="margin-top: 6px;">
            Each sub-metric is normalised to 0\u20131 using logarithmic or linear scaling,
            then the weighted sum is mapped to 0\u2013100.<br>
            <strong>Ratings:</strong>
            0\u201310 = trivial &nbsp;\u00b7&nbsp;
            11\u201325 = simple &nbsp;\u00b7&nbsp;
            26\u201350 = moderate &nbsp;\u00b7&nbsp;
            51\u201375 = complex &nbsp;\u00b7&nbsp;
            76\u2013100 = very complex
        </p>
    </div>
</div>`;
    }

    private _esc(text: string): string {
        return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }
}
