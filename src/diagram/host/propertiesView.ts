/**
 * SysML › Properties: the element at the editor's cursor, drawn as its node
 * on a diagram (name compartment, relationships, feature compartments,
 * where a definition is used), with links to related elements and buttons to
 * open its diagrams. A click in a diagram moves the cursor, so the view
 * follows the diagram's selection too.
 */

import * as vscode from 'vscode';
import { isModelDocument } from '../../modelLanguage';
import type { ModelIndex } from '../model/modelIndex';
import { propertySheet } from '../views/properties';
import type { DiagramHost } from './diagramHost';
import { DiagramPanel } from './diagramPanel';
import { propertiesBody, propertiesHtml, type PropertiesContent } from './propertiesHtml';
import { createNonce } from './webviewHtml';

const EMPTY = 'Place the cursor in a SysML element to see its properties.';

export class PropertiesViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
    static readonly viewId = 'sysmlProperties';
    private view: vscode.WebviewView | undefined;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private shownId: string | undefined;
    private readonly disposables: vscode.Disposable[] = [];

    constructor(private readonly host: DiagramHost) {
        this.disposables.push(
            vscode.window.onDidChangeTextEditorSelection(event => this.schedule(event.textEditor)),
            vscode.window.onDidChangeActiveTextEditor(editor => this.schedule(editor)),
            host.model.onDidChange(() => this.schedule(vscode.window.activeTextEditor, true)),
        );
    }

    resolveWebviewView(view: vscode.WebviewView): void {
        this.view = view;
        const media = vscode.Uri.joinPath(this.host.extensionUri, 'media');
        view.webview.options = { enableScripts: true, localResourceRoots: [media] };
        view.webview.html = propertiesHtml({
            nonce: createNonce(),
            cspSource: view.webview.cspSource,
            stylesheet: view.webview.asWebviewUri(vscode.Uri.joinPath(media, 'ui', 'sysml-ui.css')).toString(),
        }, { kind: 'empty', message: EMPTY });
        view.webview.onDidReceiveMessage(message => void this.onMessage(message), undefined, this.disposables);
        view.onDidChangeVisibility(() => { if (view.visible) this.schedule(vscode.window.activeTextEditor, true); }, undefined, this.disposables);
        view.onDidDispose(() => { this.view = undefined; this.shownId = undefined; }, undefined, this.disposables);
        this.schedule(vscode.window.activeTextEditor, true);
    }

    dispose(): void {
        if (this.timer) clearTimeout(this.timer);
        this.disposables.forEach(disposable => disposable.dispose());
    }

    private schedule(editor: vscode.TextEditor | undefined, force = false): void {
        if (!this.view?.visible || !editor || !isModelDocument(editor.document)) return;
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.update(editor, force), 150);
    }

    private async update(editor: vscode.TextEditor, force: boolean): Promise<void> {
        let index: ModelIndex;
        try {
            index = await this.host.model.load();
        } catch {
            return;
        }
        const element = index.elementAt(editor.document.uri.toString(), editor.selection.active);
        if (!force && element?.id === this.shownId) return;
        this.shownId = element?.id;
        const content: PropertiesContent = element
            ? { kind: 'sheet', sheet: propertySheet(index, element) }
            : { kind: 'empty', message: EMPTY };
        if (this.view) {
            this.view.description = element ? element.name || element.displayName : undefined;
            void this.view.webview.postMessage({ type: 'content', html: propertiesBody(content) });
        }
    }

    private async onMessage(message: { type?: string; elementId?: string; viewId?: string }): Promise<void> {
        if (message.type === 'open' && typeof message.viewId === 'string') {
            DiagramPanel.open(this.host, message.viewId);
            return;
        }
        if (message.type === 'analyze' && typeof message.elementId === 'string') {
            await vscode.commands.executeCommand('sysml.analyzeImpact', { elementId: message.elementId });
            return;
        }
        if (message.type !== 'reveal' || typeof message.elementId !== 'string') return;
        const element = (await this.host.model.load()).get(message.elementId);
        if (!element?.uri || !element.range) return;
        const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(element.uri));
        const start = new vscode.Position(element.range.start.line, element.range.start.character);
        await vscode.window.showTextDocument(document, { selection: new vscode.Range(start, start), preserveFocus: false });
    }
}
