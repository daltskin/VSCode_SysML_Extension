/**
 * Renders diagram graphs to self-contained SVG files (Markdown export, Export
 * All Diagrams): a webview running the same page and renderer as the diagram
 * tabs, whose SVG export embeds the stylesheets. The document theme unless
 * other stylesheets are given.
 */

import * as vscode from 'vscode';
import type { ViewPositions } from '../layout/positions';
import type { HostMessage, WebviewMessage } from '../protocol';
import type { DiagramGraph } from '../views/graph';
import type { DiagramStyles } from './diagramHost';
import { createNonce, webviewHtml } from './webviewHtml';

export interface SvgRenderOptions {
    /** Positions placed by hand (the view's layout file). */
    readonly positions?: ViewPositions;
    readonly lineJumps?: boolean;
}

export class SvgRenderer implements vscode.Disposable {
    private readonly panel: vscode.WebviewPanel;
    private readonly ready: Promise<void>;
    private readonly listeners: vscode.Disposable[] = [];
    private waiting: { accept(message: WebviewMessage): boolean; reject(error: Error): void } | undefined;

    constructor(
        private readonly extensionUri: vscode.Uri,
        private readonly timeoutMs = 0,
        private readonly styles?: () => Promise<DiagramStyles>,
        title = 'SysML Diagram Export',
    ) {
        this.panel = vscode.window.createWebviewPanel('sysmlDiagramExport', title,
            { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, {
                enableScripts: true,
                localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
            });
        this.listeners.push(
            this.panel.webview.onDidReceiveMessage((message: WebviewMessage) => {
                if (this.waiting?.accept(message)) this.waiting = undefined;
            }),
            this.panel.onDidDispose(() => this.waiting?.reject(new Error('Export cancelled.'))),
        );
        this.ready = this.next(message => message.type === 'ready').then(() => this.applyStyles());
        const webview = this.panel.webview;
        const media = (...path: string[]): string => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', ...path)).toString();
        webview.html = webviewHtml({
            nonce: createNonce(), cspSource: webview.cspSource,
            elkScript: media('vendor', 'elk.bundled.js'), rendererScript: media('diagram-v2', 'renderer.js'),
        });
    }

    /** Lay out and draw a graph; its SVG with the stylesheets embedded. */
    async render(graph: DiagramGraph, options: SvgRenderOptions = {}): Promise<string> {
        await this.ready;
        const rendered = this.next(message => message.type === 'rendered' || message.type === 'error');
        this.post({
            type: 'render', graph, preserveView: false, movable: false,
            ...(options.positions ? { positions: options.positions } : {}),
            settings: { lineJumps: options.lineJumps ?? true, snapGrid: 0 },
        });
        const result = await rendered;
        if (result.type === 'error') throw new Error(result.message);
        const exported = this.next(message => message.type === 'exported');
        this.post({ type: 'export', format: 'svg' });
        const message = await exported;
        return message.type === 'exported' ? message.data : '';
    }

    dispose(): void {
        this.waiting?.reject(new Error('Export cancelled.'));
        this.listeners.forEach(listener => listener.dispose());
        this.panel.dispose();
    }

    private async applyStyles(): Promise<void> {
        if (this.styles) {
            const styles = await this.styles();
            this.post({ type: 'styles', css: styles.css, themeClass: styles.themeClass });
            return;
        }
        const themes = vscode.Uri.joinPath(this.extensionUri, 'media', 'diagram-v2', 'themes');
        const read = async (name: string): Promise<string> =>
            new globalThis.TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(themes, name)));
        this.post({ type: 'styles', css: [await read('base.css'), await read('document.css')], themeClass: 'sysml-theme-document' });
    }

    private post(message: HostMessage): void {
        void this.panel.webview.postMessage(message);
    }

    /** The next message from the webview that matches. */
    private next(matches: (message: WebviewMessage) => boolean): Promise<WebviewMessage> {
        return new Promise((resolve, reject) => {
            const timer = this.timeoutMs > 0 ? setTimeout(() => reject(new Error('Diagram export timed out.')), this.timeoutMs) : undefined;
            this.waiting = {
                accept: message => {
                    if (!matches(message)) return false;
                    clearTimeout(timer);
                    resolve(message);
                    return true;
                },
                reject: error => { clearTimeout(timer); reject(error); },
            };
        });
    }
}
