/**
 * Registers the document-style diagrams with VS Code: the diagram tree,
 * commands, live updates from model changes, following the editor's cursor,
 * and reloading when settings or the user stylesheet change. Kept in one
 * entry point so extension.ts changes stay minimal.
 */

import * as vscode from 'vscode';
import { isModelDocument } from '../../modelLanguage';
import type { LspModelProvider } from '../../providers/lspModelProvider';
import type { ModelElement, ModelIndex } from '../model/modelIndex';
import { defaultViewName, newViewEdit, viewKindsFor } from '../views/viewAuthoring';
import type { CatalogNode } from '../views/viewCatalog';
import { liveViewFor } from '../views/decomposition';
import { automaticView, declaredViews, defaultViewKind, VIEW_KIND_TITLES, type ViewSpec } from '../views/viewSpec';
import { DiagramHost } from './diagramHost';
import { DiagramPanel, panelTitle } from './diagramPanel';
import { DiagramTreeProvider } from './diagramTree';

export interface DocumentDiagrams {
    /** Call when the language server has re-parsed a model file. */
    notifyFileChanged(uri: vscode.Uri | string): void;
}

export function registerDocumentDiagrams(
    context: vscode.ExtensionContext,
    provider: () => LspModelProvider | undefined,
    output?: vscode.OutputChannel,
): DocumentDiagrams {
    const host = new DiagramHost(context.extensionUri, provider, output);
    const tree = new DiagramTreeProvider(host);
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
        vscode.window.registerTreeDataProvider('sysmlDiagrams', tree),
        host.model.onDidChange(refreshAll),
        host.layouts.onDidChange(refreshAll),
        host.model.onDidChange(() => tree.refresh()),
        followEditor(host),
        vscode.languages.registerCodeActionsProvider(
            [{ language: 'sysml' }, { language: 'kerml' }],
            new CreateViewActions(host),
            { providedCodeActionKinds: [vscode.CodeActionKind.Refactor] },
        ),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration('sysml.diagrams.stylesheet')) watchStylesheet();
            if (event.affectsConfiguration('sysml.diagrams.theme') || event.affectsConfiguration('sysml.diagrams.stylesheet')) restyleAll();
            if (['lineJumps', 'showInheritedFeatures', 'snapGrid'].some(key => event.affectsConfiguration(`sysml.diagrams.${key}`))) refreshAll();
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
        vscode.commands.registerCommand('sysml.diagrams.resetNodePosition', (context?: { nodeId?: string }) => {
            if (context?.nodeId) void DiagramPanel.activePanel?.resetLayout(context.nodeId);
        }),
        vscode.commands.registerCommand('sysml.diagrams.createView', (target?: CatalogNode | CreateViewTarget) => createView(host, target)),
    );

    return { notifyFileChanged: uri => host.model.notifyFileChanged(uri) };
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
        const view = DiagramPanel.cursorMovedByDiagram ? undefined : liveViewFor(index, element);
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
    const fileRoot = uri ? index.roots.find(root => root.uri === uri) : undefined;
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
            items.push({ id: view.id, label: `$(type-hierarchy) ${panelTitle(view)}`, description: view.exposes[0]?.targetId });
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
