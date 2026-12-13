/**
 * The model the analysis panels work on: the same files, language server
 * data and change notifications as the diagrams (diagram/host/workspaceModel.ts),
 * so a panel and a diagram never disagree about what the model is.
 */

import type * as vscode from 'vscode';
import type { ModelIndex } from '../diagram/model/modelIndex';

export interface ModelSource {
    /** Every model file: open model documents and the workspace's model files. */
    files(token?: vscode.CancellationToken): Promise<vscode.Uri[]>;
    /** The merged model the diagrams draw from. */
    index(): Promise<ModelIndex>;
    /** Fires (debounced) after the language server re-parsed a model file. */
    readonly onDidChange: vscode.Event<void>;
    /** The diagrams' stylesheets (base, theme, user) and theme class, for drawings in a panel. */
    styles?(): Promise<{ readonly css: readonly string[]; readonly themeClass: string }>;
}

