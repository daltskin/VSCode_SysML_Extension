/**
 * Registers the document-style diagrams with VS Code: commands, live updates
 * from model changes, and reloading when settings or the user stylesheet
 * change. Kept in one entry point so extension.ts changes stay minimal.
 */

import * as vscode from 'vscode';
import { isModelDocument } from '../../modelLanguage';
import type { LspModelProvider } from '../../providers/lspModelProvider';
import type { ModelElement, ModelIndex } from '../model/modelIndex';
import { automaticView, declaredViews, VIEW_KIND_TITLES, type ViewSpec } from '../views/viewSpec';
import { DiagramHost } from './diagramHost';
import { DiagramPanel, panelTitle } from './diagramPanel';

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
        { dispose: () => stylesheetWatcher?.dispose() },
        host.model.onDidChange(refreshAll),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration('sysml.diagrams.stylesheet')) watchStylesheet();
            if (event.affectsConfiguration('sysml.diagrams.theme') || event.affectsConfiguration('sysml.diagrams.stylesheet')) restyleAll();
            if (event.affectsConfiguration('sysml.diagrams.lineJumps') || event.affectsConfiguration('sysml.diagrams.showInheritedFeatures')) refreshAll();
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
        vscode.commands.registerCommand('sysml.diagrams.exportSvg', () => exportActive('svg')),
        vscode.commands.registerCommand('sysml.diagrams.exportPng', () => exportActive('png')),
        vscode.commands.registerCommand('sysml.diagrams.reload', async () => {
            host.model.invalidate();
            restyleAll();
        }),
    );

    return { notifyFileChanged: uri => host.model.notifyFileChanged(uri) };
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
