/**
 * The model the document-style diagrams draw from: every SysML/KerML file in
 * the workspace (plus open, unsaved documents), merged into one ModelIndex so
 * views can expose elements declared in other files.
 */

import * as vscode from 'vscode';
import { isModelDocument } from '../../modelLanguage';
import type { LspModelProvider } from '../../providers/lspModelProvider';
import type { SysMLModelResult } from '../../providers/sysmlModelTypes';
import { ModelIndex } from '../model/modelIndex';

const MAX_FILES = 500;
const DEBOUNCE_MS = 300;

export class WorkspaceModel implements vscode.Disposable {
    private readonly changed = new vscode.EventEmitter<void>();
    /** Fires (debounced) when a model file changed and the index should be rebuilt. */
    readonly onDidChange = this.changed.event;
    private index: Promise<ModelIndex> | undefined;
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(private readonly provider: () => LspModelProvider | undefined) {}

    /** The merged model index, loaded on first use and after changes. */
    load(): Promise<ModelIndex> {
        this.index ??= this.build().catch(error => {
            this.index = undefined;
            throw error;
        });
        return this.index;
    }

    /** A model file changed (called after the language server re-parsed it). */
    notifyFileChanged(uri: vscode.Uri | string): void {
        const path = typeof uri === 'string' ? uri : uri.toString();
        if (!/\.(sysml|kerml)$/i.test(path) && !vscode.workspace.textDocuments.some(d => d.uri.toString() === path && isModelDocument(d))) return;
        this.invalidate();
    }

    /** Drop the cached index and notify listeners (debounced). */
    invalidate(): void {
        this.index = undefined;
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => {
            this.timer = undefined;
            this.changed.fire();
        }, DEBOUNCE_MS);
    }

    dispose(): void {
        if (this.timer) clearTimeout(this.timer);
        this.changed.dispose();
    }

    private async build(): Promise<ModelIndex> {
        const provider = this.provider();
        if (!provider) throw new Error('The SysML language server is not running yet.');
        const uris = await this.files();
        const results = await Promise.all(uris.map(async uri => {
            try {
                return await provider.getModel(uri, ['elements', 'relationships', 'diagnostics']);
            } catch {
                return undefined;
            }
        }));
        const models: SysMLModelResult[] = [];
        const sources: string[] = [];
        results.forEach((result, i) => {
            if (result) {
                models.push(result);
                sources.push(uris[i]);
            }
        });
        const texts = await Promise.all(sources.map(readText));
        return new ModelIndex(models, sources, texts);
    }

    private async files(): Promise<string[]> {
        const open = vscode.workspace.textDocuments.filter(isModelDocument).map(d => d.uri.toString());
        const found = vscode.workspace.workspaceFolders?.length
            ? (await vscode.workspace.findFiles('**/*.{sysml,kerml}', '**/node_modules/**', MAX_FILES)).map(u => u.toString())
            : [];
        return [...new Set([...open, ...found])].sort();
    }
}

/** The document's text: the editor's (unsaved edits included) when open, else the file's. */
async function readText(uri: string): Promise<string | undefined> {
    const open = vscode.workspace.textDocuments.find(document => document.uri.toString() === uri);
    if (open) return open.getText();
    try {
        return new globalThis.TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.parse(uri)));
    } catch {
        return undefined;
    }
}
