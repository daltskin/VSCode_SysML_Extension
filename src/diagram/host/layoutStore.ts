/**
 * Reads and writes the layout files that keep positions placed by hand
 * (layout/positions.ts): `Camera.sysml` → `Camera.sysml.layout.json`, beside
 * the file that declares the view (or, for an automatic view, the element it
 * shows).
 */

import * as vscode from 'vscode';
import type { ModelIndex } from '../model/modelIndex';
import {
    EMPTY_LAYOUT_FILE, LAYOUT_FILE_SUFFIX, parseLayoutFile, serializeLayoutFile, withoutNode, withViewPositions,
    type LayoutFile, type ViewPositions,
} from '../layout/positions';

export class LayoutStore implements vscode.Disposable {
    private readonly changed = new vscode.EventEmitter<vscode.Uri>();
    /** Fires when a layout file changes on disk (not for this store's own writes). */
    readonly onDidChange = this.changed.event;
    private readonly watcher: vscode.FileSystemWatcher;
    /** Content this store last wrote, by file, to tell its own writes from others'. */
    private readonly written = new Map<string, string>();

    constructor() {
        this.watcher = vscode.workspace.createFileSystemWatcher(`**/*${LAYOUT_FILE_SUFFIX}`);
        const onEvent = (uri: vscode.Uri): void => void this.onFileEvent(uri);
        this.watcher.onDidChange(onEvent);
        this.watcher.onDidCreate(onEvent);
        this.watcher.onDidDelete(onEvent);
    }

    /** The layout file of a view, if the view's source file is known and writable. */
    fileFor(index: ModelIndex, viewId: string): vscode.Uri | undefined {
        const auto = /^auto:[A-Za-z]+:(.*)$/.exec(viewId);
        const element = index.get(auto ? auto[1] : viewId);
        if (!element?.uri) return undefined;
        const source = vscode.Uri.parse(element.uri);
        if (source.scheme === 'untitled') return undefined;
        return source.with({ path: `${source.path}${LAYOUT_FILE_SUFFIX}` });
    }

    async read(file: vscode.Uri | undefined): Promise<LayoutFile> {
        if (!file) return EMPTY_LAYOUT_FILE;
        try {
            return parseLayoutFile(new globalThis.TextDecoder().decode(await vscode.workspace.fs.readFile(file)));
        } catch {
            return EMPTY_LAYOUT_FILE;
        }
    }

    async positions(file: vscode.Uri | undefined, viewId: string): Promise<ViewPositions | undefined> {
        return (await this.read(file)).views[viewId];
    }

    async save(file: vscode.Uri, viewId: string, positions: ViewPositions | undefined): Promise<void> {
        await this.write(file, withViewPositions(await this.read(file), viewId, positions));
    }

    async resetNode(file: vscode.Uri, viewId: string, nodeId: string): Promise<void> {
        const layout = await this.read(file);
        const view = layout.views[viewId];
        if (view) await this.write(file, withViewPositions(layout, viewId, withoutNode(view, nodeId)));
    }

    dispose(): void {
        this.watcher.dispose();
        this.changed.dispose();
    }

    private async write(file: vscode.Uri, layout: LayoutFile): Promise<void> {
        if (!Object.keys(layout.views).length) {
            // Nothing placed by hand any more: no file.
            this.written.set(file.toString(), '');
            try {
                await vscode.workspace.fs.delete(file);
            } catch {
                // already gone
            }
            return;
        }
        const text = serializeLayoutFile(layout);
        this.written.set(file.toString(), text);
        await vscode.workspace.fs.writeFile(file, new globalThis.TextEncoder().encode(text));
    }

    private async onFileEvent(uri: vscode.Uri): Promise<void> {
        let text: string;
        try {
            text = new globalThis.TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
        } catch {
            text = '';
        }
        if (this.written.get(uri.toString()) === text) return;
        this.written.delete(uri.toString());
        this.changed.fire(uri);
    }
}
