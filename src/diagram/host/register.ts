/**
 * Registers the document-style diagrams with VS Code: the diagram tree,
 * commands, live updates from model changes, following the editor's cursor,
 * and reloading when settings or the user stylesheet change. Kept in one
 * entry point so extension.ts changes stay minimal.
 */

import * as vscode from 'vscode';
import { isModelDocument } from '../../modelLanguage';
import type { LspModelProvider } from '../../providers/lspModelProvider';
import type { ModelSource } from '../../panels/modelSource';
import type { ModelElement, ModelIndex } from '../model/modelIndex';
import { defaultViewName, newViewEdit, viewKindsFor } from '../views/viewAuthoring';
import type { CatalogNode } from '../views/viewCatalog';
import { drillTargets, liveViewFor } from '../views/decomposition';
import { buildDiagramGraph } from '../pipeline';
import { ARRANGE_ACTIONS } from '../protocol';
import { automaticView, automaticViewElementId, declaredViews, defaultViewKind, parseViewId, VIEW_KIND_TITLES, type ViewSpec } from '../views/viewSpec';
import { DiagramHost, graphOptionsOf } from './diagramHost';
import { DiagramPanel, panelTitle, pickViewKind } from './diagramPanel';
import { DiagramTreeProvider } from './diagramTree';
import { PropertiesViewProvider } from './propertiesView';
import { SvgRenderer } from './svgRenderer';

export interface DocumentDiagrams {
    /** Call when the language server has re-parsed a model file. */
    notifyFileChanged(uri: vscode.Uri | string): void;
    /** The model the diagrams draw from, for the analysis panels to share. */
    readonly modelSource: ModelSource;
}

export function registerDocumentDiagrams(
    context: vscode.ExtensionContext,
    provider: () => LspModelProvider | undefined,
    output?: vscode.OutputChannel,
): DocumentDiagrams {
    const host = new DiagramHost(context.extensionUri, provider, output, context.workspaceState);
    const tree = new DiagramTreeProvider(host);
    const properties = new PropertiesViewProvider(host);
    let stylesheetWatcher: vscode.FileSystemWatcher | undefined;

    const refreshAll = (): void => { for (const panel of DiagramPanel.all()) void panel.refresh(true); };
    const restyleAll = (): void => { for (const panel of DiagramPanel.all()) void panel.applyStyles(); };
    const watchStylesheet = (): void => {
        stylesheetWatcher?.dispose();
        stylesheetWatcher = undefined;
        const uri = host.stylesheetUri();
        if (!uri || uri.scheme !== 'file') return;
        stylesheetWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), uri.path.split('/').pop() ?? ''));
        stylesheetWatcher.onDidChange(restyleAll);
        stylesheetWatcher.onDidCreate(restyleAll);
        stylesheetWatcher.onDidDelete(restyleAll);
    };
    watchStylesheet();

    context.subscriptions.push(
        host,
        tree,
        { dispose: () => stylesheetWatcher?.dispose() },
        diagramTreeView(tree),
        properties,
        vscode.window.registerWebviewViewProvider(PropertiesViewProvider.viewId, properties),
        host.model.onDidChange(refreshAll),
        host.layouts.onDidChange(refreshAll),
        host.model.onDidChange(() => tree.refresh()),
        host.onDidChangeViewKind(() => tree.refresh()),
        followEditor(host),
        vscode.languages.registerCodeActionsProvider(
            [{ language: 'sysml' }, { language: 'kerml' }],
            new CreateViewActions(host),
            { providedCodeActionKinds: [vscode.CodeActionKind.Refactor] },
        ),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration('sysml.diagrams.stylesheet')) watchStylesheet();
            if (event.affectsConfiguration('sysml.diagrams.theme') || event.affectsConfiguration('sysml.diagrams.stylesheet')) restyleAll();
            if (['lineJumps', 'showInheritedFeatures', 'snapGrid', 'actionBodies', 'qualifiedNames', 'layoutDirection', 'spacing', 'maxCompartmentRows', 'wrapLongFlows', 'packUnconnected', 'aspectRatio'].some(key => event.affectsConfiguration(`sysml.diagrams.${key}`))) refreshAll();
        }),
        vscode.window.onDidChangeActiveColorTheme(() => { if (host.settings().theme === 'auto') restyleAll(); }),
        vscode.workspace.onDidSaveTextDocument(document => {
            const sheet = host.stylesheetUri();
            if (sheet && document.uri.toString() === sheet.toString()) restyleAll();
        }),

        vscode.commands.registerCommand('sysml.diagrams.open', async (viewId?: string) => {
            if (typeof viewId === 'string' && viewId) {
                DiagramPanel.open(host, viewId);
                return;
            }
            const index = await loadIndex(host);
            if (!index) return;
            const picked = await pickView(index);
            if (picked) DiagramPanel.open(host, picked.id);
        }),
        vscode.commands.registerCommand('sysml.diagrams.openLive', () => openLive(host)),
        vscode.commands.registerCommand('sysml.diagrams.lockLive', () => DiagramPanel.livePanel?.lock()),
        vscode.commands.registerCommand('sysml.diagrams.exportSvg', () => exportActive('svg')),
        vscode.commands.registerCommand('sysml.diagrams.exportPng', () => exportActive('png')),
        vscode.commands.registerCommand('sysml.diagrams.reload', async () => {
            host.model.invalidate();
            restyleAll();
        }),
        vscode.commands.registerCommand('sysml.diagrams.refreshTree', () => {
            host.model.invalidate();
            tree.refresh();
        }),
        vscode.commands.registerCommand('sysml.diagrams.back', () => DiagramPanel.activePanel?.goBack()),
        vscode.commands.registerCommand('sysml.diagrams.forward', () => DiagramPanel.activePanel?.goForward()),
        vscode.commands.registerCommand('sysml.diagrams.openToSide', (node?: CatalogNode) => {
            if (node?.viewId) DiagramPanel.open(host, node.viewId, vscode.ViewColumn.Beside);
        }),
        vscode.commands.registerCommand('sysml.diagrams.revealSource', async (node?: CatalogNode) => {
            const index = node?.elementId ? await loadIndex(host) : undefined;
            const element = index?.get(node?.elementId);
            if (element) await showSource(element);
        }),
        // From the diagram's context menu (webview/context: its data-vscode-context) or the command palette.
        vscode.commands.registerCommand('sysml.diagrams.resetLayout', () => DiagramPanel.activePanel?.resetLayout()),
        // Navigating a large model (views/decomposition.ts), from a node's context menu.
        vscode.commands.registerCommand('sysml.diagrams.openDefinitionDiagram', (context?: { elementId?: string }) => {
            if (context?.elementId) DiagramPanel.activePanel?.openFor(context.elementId, 'definition');
        }),
        vscode.commands.registerCommand('sysml.diagrams.openElementDiagram', (context?: { elementId?: string }) => {
            if (context?.elementId) DiagramPanel.activePanel?.openFor(context.elementId, 'usage');
        }),
        vscode.commands.registerCommand('sysml.diagrams.showUsages', (context?: { elementId?: string }) => {
            if (context?.elementId) void DiagramPanel.activePanel?.showUsages(context.elementId);
        }),
        // Show a diagram as another kind: from the tree, a node's context menu, or the palette (the active diagram's element).
        vscode.commands.registerCommand('sysml.diagrams.showAs', async (target?: { elementId?: string; viewId?: string }) => {
            const panel = DiagramPanel.activePanel;
            // A node of the active diagram (its context menu), or the active diagram's element.
            if (!target || (panel && target.elementId && !('children' in target))) {
                await panel?.pickShowAs(target?.elementId);
                return;
            }
            const index = target.elementId ? await loadIndex(host) : undefined;
            const element = index?.get(target.elementId);
            if (!index || !element) return;
            const current = target.viewId ? parseViewId(index, target.viewId)?.kind : undefined;
            const kind = await pickViewKind(index, element, current);
            const view = kind && automaticView(index, element, kind);
            if (!kind || !view) return;
            await host.chooseViewKind(element, kind);
            DiagramPanel.open(host, view.id);
        }),
        vscode.commands.registerCommand('sysml.diagrams.resetNodePosition', (context?: { nodeId?: string }) => {
            if (context?.nodeId) void DiagramPanel.activePanel?.resetLayout(context.nodeId);
        }),
        // Fine-tuning the layout by hand (layout/layoutEdits.ts), from the diagram's context menu.
        vscode.commands.registerCommand('sysml.diagrams.hideElement', (context?: DiagramMenuContext) => {
            const ids = hideTargets(context);
            if (ids.length) void DiagramPanel.activePanel?.hide(ids);
        }),
        vscode.commands.registerCommand('sysml.diagrams.showHidden', () => DiagramPanel.activePanel?.showHidden()),
        vscode.commands.registerCommand('sysml.diagrams.resetRoute', (context?: DiagramMenuContext) => {
            if (context?.edgeId) void DiagramPanel.activePanel?.unpin({ edgeId: context.edgeId });
        }),
        vscode.commands.registerCommand('sysml.diagrams.resetLabel', (context?: DiagramMenuContext) => {
            if (context?.labelKey) void DiagramPanel.activePanel?.unpin({ labelKey: context.labelKey });
        }),
        vscode.commands.registerCommand('sysml.diagrams.undoLayout', () => DiagramPanel.activePanel?.undoLayout()),
        vscode.commands.registerCommand('sysml.diagrams.redoLayout', () => DiagramPanel.activePanel?.redoLayout()),
        ...ARRANGE_ACTIONS.map(action => vscode.commands.registerCommand(`sysml.diagrams.arrange.${action}`, () => DiagramPanel.activePanel?.arrange(action))),
        vscode.commands.registerCommand('sysml.diagrams.createView', (target?: CatalogNode | CreateViewTarget) => createView(host, target)),
        // From the Model tree: the element's diagram, else the diagram of the nearest owner that has one.
        vscode.commands.registerCommand('sysml.diagrams.openForElement', (item?: ModelTreeTarget) => openForElement(host, item)),
        vscode.commands.registerCommand('sysml.diagrams.exportAll', () => exportAll(host)),
        // From the analysis panels: the diagram an element appears in (its own owner's), with it selected.
        vscode.commands.registerCommand('sysml.diagrams.showElement', (elementId?: string) => showElement(host, elementId)),
    );

    return {
        notifyFileChanged: uri => host.model.notifyFileChanged(uri),
        modelSource: {
            files: token => host.model.files(token), index: () => host.model.load(), onDidChange: host.model.onDidChange,
            styles: () => host.styles(),
        },
    };
}

/** The Diagrams view, which selects the view of the active diagram tab. */
function diagramTreeView(tree: DiagramTreeProvider): vscode.Disposable {
    const view = vscode.window.createTreeView('sysmlDiagrams', { treeDataProvider: tree, showCollapseAll: true });
    const select = async (viewId: string | undefined): Promise<void> => {
        if (!viewId || !view.visible) return;
        const node = await tree.nodeFor(viewId);
        if (node && view.selection[0] !== node) await view.reveal(node, { select: true, focus: false, expand: false }).then(undefined, () => undefined);
    };
    return vscode.Disposable.from(
        view,
        DiagramPanel.onDidChangeShownView(viewId => void select(viewId)),
        view.onDidChangeVisibility(() => void select(DiagramPanel.activePanel?.viewId)),
    );
}

/**
 * Following the editor: the element at the cursor is selected in the open
 * diagrams that show it (or the nearest owner they show). The live diagram
 * also changes to the element's diagram (decomposition.ts `liveViewFor`).
 */
function followEditor(host: DiagramHost): vscode.Disposable {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = async (editor: vscode.TextEditor | undefined): Promise<void> => {
        if (!editor || !isModelDocument(editor.document)) return;
        const panels = DiagramPanel.all();
        if (!panels.length) return;
        const live = DiagramPanel.livePanel;
        let index = panels.find(panel => panel.model)?.model;
        if (live) {
            try { index = await host.model.load(); } catch { /* keep the last rendered model */ }
        }
        const element = index?.elementAt(editor.document.uri.toString(), editor.selection.active);
        if (!index || !element) return;
        const ids = ownerChain(index, element);
        for (const panel of panels) if (panel !== live) panel.reveal(ids);
        if (!live) return;
        // A click in a diagram moved the cursor: select, but stay on the view clicked in.
        const clicked = DiagramPanel.cursorMovedByDiagram(editor.document.uri.toString(), editor.selection.active);
        const view = clicked ? undefined : liveViewFor(index, element);
        if (view) live.follow(view.id, ids);
        else live.reveal(ids);
    };
    const schedule = (editor: vscode.TextEditor | undefined): void => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = undefined; void sync(editor); }, 150);
    };
    const subscriptions = [
        vscode.window.onDidChangeTextEditorSelection(event => schedule(event.textEditor)),
        vscode.window.onDidChangeActiveTextEditor(schedule),
    ];
    return { dispose: () => { if (timer) clearTimeout(timer); subscriptions.forEach(s => s.dispose()); } };
}

/** The element and its owners, innermost first: what a diagram selects, the first it shows. */
function ownerChain(index: ModelIndex, element: ModelElement): string[] {
    const ids: string[] = [];
    for (let current: ModelElement | undefined = element; current; current = index.owner(current)) ids.push(current.id);
    return ids;
}

/**
 * Open the live diagram beside the editor, on the diagram of the element at
 * the cursor; else of the file's first package, else of the first view.
 */
async function openLive(host: DiagramHost): Promise<void> {
    const index = await loadIndex(host);
    if (!index) return;
    const editor = vscode.window.activeTextEditor;
    const uri = editor && isModelDocument(editor.document) ? editor.document.uri.toString() : undefined;
    const element = editor && uri ? index.elementAt(uri, editor.selection.active) : undefined;
    const fileRoot = uri ? index.roots.find(root => index.isDeclaredIn(root.id, uri)) : undefined;
    const view = liveViewFor(index, element) ?? liveViewFor(index, fileRoot) ?? declaredViews(index)[0];
    if (!view) {
        vscode.window.showInformationMessage('No diagram to show: the model has no package, part, action, state or view yet.');
        return;
    }
    DiagramPanel.openLive(host, view.id, element ? ownerChain(index, element) : undefined);
}

async function showSource(element: ModelElement): Promise<void> {
    if (!element.uri || !element.range) return;
    const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(element.uri));
    const start = new vscode.Position(element.range.start.line, element.range.start.character);
    await vscode.window.showTextDocument(document, { selection: new vscode.Range(start, start) });
}

/** "Create View" from a code action: the element under the cursor. */
/** What a diagram's context menu passes: the data-vscode-context of what was clicked and of the diagram. */
interface DiagramMenuContext {
    readonly nodeId?: string;
    readonly edgeId?: string;
    readonly labelKey?: string;
    readonly sysmlSelection?: readonly string[];
}

/** Hiding a node that is selected hides the whole selection; otherwise just what was clicked. */
export function hideTargets(context: DiagramMenuContext | undefined): string[] {
    if (!context) return [];
    if (context.nodeId) {
        const selection = context.sysmlSelection ?? [];
        return selection.includes(context.nodeId) ? [...selection] : [context.nodeId];
    }
    return context.edgeId ? [context.edgeId] : [];
}

interface CreateViewTarget {
    readonly uri: string;
    readonly elementId: string;
}

/** The element a view would be made for: the innermost one at the position with a standard view, or a package. */
function viewTargetAt(index: ModelIndex, uri: string, position: vscode.Position): ModelElement | undefined {
    for (let element = index.elementAt(uri, position); element; element = index.owner(element)) {
        if (defaultViewKind(element) && element.kind !== 'view') return element;
    }
    return undefined;
}

class CreateViewActions implements vscode.CodeActionProvider {
    constructor(private readonly host: DiagramHost) {}

    async provideCodeActions(document: vscode.TextDocument, range: vscode.Range): Promise<vscode.CodeAction[]> {
        let index: ModelIndex;
        try {
            index = await this.host.model.load();
        } catch {
            return [];
        }
        const element = viewTargetAt(index, document.uri.toString(), range.start);
        if (!element) return [];
        const kind = defaultViewKind(element);
        const action = new vscode.CodeAction(
            `Create ${kind ? VIEW_KIND_TITLES[kind] : 'view'} of '${element.name || element.displayName}'`,
            vscode.CodeActionKind.Refactor,
        );
        const target: CreateViewTarget = { uri: document.uri.toString(), elementId: element.id };
        action.command = { command: 'sysml.diagrams.createView', title: action.title, arguments: [target] };
        return [action];
    }
}

/**
 * Insert a view usage for an element (from a code action, the diagram tree,
 * or the cursor), then open it once the language server has parsed it.
 */
async function createView(host: DiagramHost, target?: CatalogNode | CreateViewTarget): Promise<void> {
    const index = await loadIndex(host);
    if (!index) return;
    let element: ModelElement | undefined;
    if (target && 'elementId' in target && target.elementId) {
        element = index.get(target.elementId);
    } else {
        const editor = vscode.window.activeTextEditor;
        if (editor && isModelDocument(editor.document)) element = viewTargetAt(index, editor.document.uri.toString(), editor.selection.active);
    }
    if (!element?.uri) {
        vscode.window.showInformationMessage('Place the cursor on a package, part, action or state to create a view of it.');
        return;
    }
    const kinds = viewKindsFor(element);
    const kindPick = await vscode.window.showQuickPick(
        kinds.map((viewKind, i) => ({ label: VIEW_KIND_TITLES[viewKind], description: i === 0 ? 'standard view' : undefined, viewKind })),
        { placeHolder: `Kind of view of '${element.name || element.displayName}'` },
    );
    if (!kindPick) return;
    const name = await vscode.window.showInputBox({
        prompt: 'Name of the view',
        value: defaultViewName(element, kindPick.viewKind),
        validateInput: value => value.trim() ? undefined : 'Enter a name',
    });
    if (!name) return;
    const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(element.uri));
    const editorOptions = vscode.window.visibleTextEditors.find(editor => editor.document === document)?.options;
    const indentUnit = editorOptions?.insertSpaces === false ? '\t' : ' '.repeat(Number(editorOptions?.tabSize) || 4);
    const insertion = newViewEdit(index, element, {
        kind: kindPick.viewKind, name, indentUnit,
        lineText: line => line < document.lineCount ? document.lineAt(line).text : '',
        eol: document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n',
    });
    if (!insertion) return;
    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, new vscode.Position(insertion.line, insertion.character), insertion.text);
    if (!await vscode.workspace.applyEdit(edit)) return;
    const editor = await vscode.window.showTextDocument(document);
    const viewLine = insertion.line + 2;
    editor.revealRange(new vscode.Range(viewLine, 0, viewLine + 2, 0), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    // Open the new view as soon as the model has it.
    const opened = await waitForView(host, name.trim(), document.uri.toString(), 10_000);
    if (opened) DiagramPanel.open(host, opened, vscode.ViewColumn.Beside);
}

function waitForView(host: DiagramHost, name: string, uri: string, timeoutMs: number): Promise<string | undefined> {
    return new Promise(resolve => {
        const find = async (): Promise<string | undefined> => {
            try {
                const index = await host.model.load();
                return declaredViews(index).find(view => view.name === name && index.get(view.elementId)?.uri === uri)?.id;
            } catch {
                return undefined;
            }
        };
        const timer = setTimeout(() => { subscription.dispose(); resolve(undefined); }, timeoutMs);
        const subscription = host.model.onDidChange(async () => {
            const id = await find();
            if (!id) return;
            clearTimeout(timer);
            subscription.dispose();
            resolve(id);
        });
    });
}

/** A Model tree item (explorer/modelExplorerProvider.ts ModelTreeItem). */
interface ModelTreeTarget {
    readonly elementUri?: vscode.Uri;
    readonly element?: { readonly symbolId?: string; readonly range?: vscode.Range };
}

async function openForElement(host: DiagramHost, item: ModelTreeTarget | undefined): Promise<void> {
    if (!item?.elementUri || !item.element) return;
    const index = await loadIndex(host);
    if (!index) return;
    const element = index.bySymbolId(item.element.symbolId)
        ?? (item.element.range ? index.elementAt(item.elementUri.toString(), item.element.range.start) : undefined);
    if (!element) {
        vscode.window.showInformationMessage('This element is not in the diagram model yet: save the file and try again.');
        return;
    }
    const view = element.kind === 'view' ? liveViewFor(index, element) : drillTargets(index, element).usage ?? liveViewFor(index, element);
    if (!view) {
        vscode.window.showInformationMessage(`No diagram shows ${element.name || element.displayName}.`);
        return;
    }
    const panel = DiagramPanel.open(host, view.id);
    panel.revealAfterRenderOf(ownerChain(index, element));
}

/** Open the diagram an element is drawn in, the live diagram's choice for it, with the element selected. */
async function showElement(host: DiagramHost, elementId: string | undefined): Promise<void> {
    const index = elementId ? await loadIndex(host) : undefined;
    const element = index?.get(elementId);
    if (!index || !element) return;
    const view = liveViewFor(index, element);
    if (!view) {
        vscode.window.showInformationMessage(`No diagram shows ${element.name || element.displayName}.`);
        return;
    }
    DiagramPanel.open(host, view.id).revealAfterRenderOf(ownerChain(index, element));
}

/**
 * Export All Diagrams: every view declared in the model as an SVG file with
 * the current theme, the user stylesheet and the positions placed by hand.
 */
async function exportAll(host: DiagramHost): Promise<void> {
    const index = await loadIndex(host);
    if (!index) return;
    const views = declaredViews(index);
    if (!views.length) {
        vscode.window.showInformationMessage('The model declares no views. Create one with SysML: Create View… first.');
        return;
    }
    const folders = await vscode.window.showOpenDialog({
        canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
        openLabel: 'Export Here', title: `Export ${views.length} diagram${views.length === 1 ? '' : 's'} as SVG`,
        defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
    });
    const folder = folders?.[0];
    if (!folder) return;
    const settings = host.settings();
    let written = 0;
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Exporting diagrams', cancellable: true }, async (progress, token) => {
        const renderer = new SvgRenderer(host.extensionUri, 60_000, () => host.styles());
        token.onCancellationRequested(() => renderer.dispose());
        const used = new Set<string>();
        try {
            for (const view of views) {
                if (token.isCancellationRequested) break;
                progress.report({ message: view.name, increment: 100 / views.length });
                const graph = buildDiagramGraph(index, view, graphOptionsOf(settings));
                const file = host.layouts.fileFor(index, view.id);
                const positions = file ? await host.layouts.positions(file, view.id) : undefined;
                const svg = await renderer.render(graph, { ...(positions ? { positions } : {}), lineJumps: settings.lineJumps });
                let name = view.name.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'diagram';
                for (let n = 2; used.has(name.toLowerCase()); n++) name = `${name}_${n}`;
                used.add(name.toLowerCase());
                await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(folder, `${name}.svg`), new globalThis.TextEncoder().encode(svg));
                written++;
            }
        } finally {
            renderer.dispose();
        }
    });
    if (written) {
        const action = await vscode.window.showInformationMessage(`Exported ${written} diagram${written === 1 ? '' : 's'} to ${folder.fsPath}.`, 'Reveal');
        if (action === 'Reveal') void vscode.commands.executeCommand('revealFileInOS', folder);
    }
}

function exportActive(format: 'svg' | 'png'): void {
    const panel = DiagramPanel.activePanel;
    if (!panel) {
        vscode.window.showInformationMessage('Open a SysML diagram first (SysML: Open Diagram).');
        return;
    }
    panel.requestExport(format);
}

async function loadIndex(host: DiagramHost): Promise<ModelIndex | undefined> {
    try {
        return await host.model.load();
    } catch (error) {
        vscode.window.showErrorMessage(`Could not load the SysML model: ${error instanceof Error ? error.message : String(error)}`);
        return undefined;
    }
}

interface ViewPick extends vscode.QuickPickItem {
    readonly id: string;
}

/**
 * Views to choose from: the view usages declared in the model, then the
 * automatic views (Table 34) of the elements in the active document.
 */
async function pickView(index: ModelIndex): Promise<ViewSpec | undefined> {
    const declared = declaredViews(index);
    const activeUri = vscode.window.activeTextEditor && isModelDocument(vscode.window.activeTextEditor.document)
        ? vscode.window.activeTextEditor.document.uri.toString() : undefined;
    const automatic: ViewSpec[] = [];
    const visit = (element: ModelElement, depth: number): void => {
        if (depth > 3) return;
        if (!activeUri || element.uri === activeUri) {
            const view = automaticView(index, element);
            if (view) automatic.push(view);
        }
        for (const child of index.children(element.id)) {
            if (child.kind === 'package' || child.isDefinition || /^(part|action|state)$/.test(child.kind)) visit(child, depth + 1);
        }
    };
    for (const root of index.roots) visit(root, 0);

    const items: (ViewPick | vscode.QuickPickItem)[] = [];
    if (declared.length) {
        items.push({ label: 'Views in the model', kind: vscode.QuickPickItemKind.Separator });
        for (const view of declared) {
            items.push({ id: view.id, label: `$(symbol-class) ${view.name}`, description: VIEW_KIND_TITLES[view.kind], detail: view.exposes.map(e => `expose ${e.text}`).join(', ') });
        }
    }
    if (automatic.length) {
        items.push({ label: activeUri ? 'Automatic views (active file)' : 'Automatic views', kind: vscode.QuickPickItemKind.Separator });
        for (const view of automatic) {
            items.push({ id: view.id, label: `$(type-hierarchy) ${panelTitle(view)}`, description: automaticViewElementId(view.id) });
        }
    }
    if (!items.length) {
        vscode.window.showInformationMessage('No views found. Declare a view, e.g. view overview : GeneralView { expose MyPackage::*; }');
        return undefined;
    }
    const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Open a SysML diagram', matchOnDescription: true, matchOnDetail: true });
    if (!picked || !('id' in picked)) return undefined;
    return [...declared, ...automatic].find(view => view.id === picked.id);
}
