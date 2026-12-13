/**
 * The model the document-style diagrams draw from: every SysML/KerML file in
 * the workspace (plus open, unsaved documents), merged into one ModelIndex so
 * views can expose elements declared in other files. The analysis panels
 * (Impact Analysis, Model Workbench) load the same files and refresh on the
 * same changes (panels/modelSource.ts).
 */

import * as vscode from 'vscode';
import { isModelDocument } from '../../modelLanguage';
import type { LspModelProvider } from '../../providers/lspModelProvider';
import { findWorkspaceModelFiles } from '../../providers/workspaceFiles';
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
        const uris = (await this.files()).map(uri => uri.toString());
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
        return new ModelIndex(models, sources);
    }

    /**
     * The model's files: open model documents and the workspace's model files
     * (`sysml.scan.skipDirectories` honoured, as everywhere else), sorted.
     */
    async files(token?: vscode.CancellationToken): Promise<vscode.Uri[]> {
        const open = vscode.workspace.textDocuments.filter(isModelDocument).map(d => d.uri);
        const found = vscode.workspace.workspaceFolders?.length ? (await findWorkspaceModelFiles(token)).slice(0, MAX_FILES) : [];
        const byKey = new Map([...open, ...found].map(uri => [uri.toString(), uri]));
        return [...byKey.keys()].sort().map(key => byKey.get(key) as vscode.Uri);
    }
}
