import { telemetry } from '../telemetry';
/**
 * SysML v2 Language Client
 *
 * Manages the lifecycle of the LSP client that connects to the
 * sysml-v2-lsp language server.  The server is shipped as an npm
 * dependency and launched directly via IPC transport — matching
 * the approach used by the working sysml-v2-lsp extension.
 */

import * as vscode from 'vscode';
import {
    BaseLanguageClient,
    LanguageClientOptions,
    ProgressToken,
    WorkDoneProgressBegin,
} from 'vscode-languageclient';
import type { SysMLStatusParams } from '../providers/sysmlModelTypes';
import { hideParseProgress, showParseProgress } from '../statusBar';
import { createLanguageClient } from './createClient';

let client: BaseLanguageClient | undefined;

// ── WorkDoneProgress timeout protection ──────────────────────────
// The LSP server creates a WorkDoneProgress token (begin → … → end)
// for each parse.  When a parse is cancelled mid-flight the promise
// never resolves, so progress.done() is never called and the
// "Parsing …" spinner gets stuck.  We track active "Parsing" tokens
// here and force-end them after a safety timeout.
const PROGRESS_TIMEOUT_MS = 30_000;
let activeParsingToken: ProgressToken | undefined;
let parsingTimeoutHandle: ReturnType<typeof setTimeout> | undefined;

/**
 * Start the SysML v2 language server and return the running client.
 */
export function startLanguageClient(
    context: vscode.ExtensionContext,
    outputChannel: vscode.LogOutputChannel,
    onServerParseDone?: (uri?: string) => void,
): BaseLanguageClient {
    const clientOptions: LanguageClientOptions = {
        documentSelector: [
            // Match both language modes regardless of URI scheme so the
            // client works for local files (desktop) and virtual file
            // systems on the web (e.g. vscode-vfs:// on vscode.dev).
            { language: 'sysml' },
            { language: 'kerml' },
        ],
        synchronize: {
            fileEvents: vscode.workspace.createFileSystemWatcher('**/*.{sysml,kerml}'),
        },
        outputChannel,
        traceOutputChannel: outputChannel,

        // Tell the server whether a .code-workspace was opened so it
        // can decide whether to pre-parse workspace files on startup.
        initializationOptions: {
            isWorkspaceFile: !!(vscode.workspace.workspaceFile
                && vscode.workspace.workspaceFile.scheme === 'file'),
        },

        // Disable inlay hints by default — they interfere with renaming
        // and editing identifiers in SysML files.  Users can opt-in via
        // the "sysml.inlayHints.enabled" setting.
        middleware: {
            provideInlayHints: (document, range, token, next) => {
                const enabled = vscode.workspace
                    .getConfiguration('sysml')
                    .get<boolean>('inlayHints.enabled', false);
                if (!enabled) {
                    return undefined;
                }
                return next(document, range, token);
            },

            // Suppress the built-in VS Code "Parsing …" progress
            // indicator for "Parsing" tokens — our custom animated
            // status-bar item in extension.ts handles this instead.
            // We still track the token for timeout-safety but never
            // forward "Parsing" progress to VS Code's default UI.
            handleWorkDoneProgress: (token, params, next) => {
                if ('kind' in params && params.kind === 'begin') {
                    const beginParams = params as WorkDoneProgressBegin;
                    if (beginParams.title === 'Parsing') {
                        // Track this as active parsing token
                        if (parsingTimeoutHandle) {
                            clearTimeout(parsingTimeoutHandle);
                        }
                        activeParsingToken = token;
                        parsingTimeoutHandle = setTimeout(() => {
                            activeParsingToken = undefined;
                            parsingTimeoutHandle = undefined;
                        }, PROGRESS_TIMEOUT_MS);
                        // Don't forward to VS Code — our animation handles it
                        return;
                    }
                } else if ('kind' in params && params.kind === 'end') {
                    if (token === activeParsingToken) {
                        activeParsingToken = undefined;
                        if (parsingTimeoutHandle) {
                            clearTimeout(parsingTimeoutHandle);
                            parsingTimeoutHandle = undefined;
                        }
                        // Don't forward to VS Code
                        return;
                    }
                } else if (token === activeParsingToken) {
                    // Suppress report/progress for parsing tokens too
                    return;
                }
                next(token, params);
            },
        },
    };

    client = createLanguageClient(context, clientOptions, outputChannel);

    // ─── Standard-library content provider ─────────────────────────
    // On the web the standard library lives only in memory inside the
    // server's Web Worker (no filesystem), so Go-to-Definition targets
    // use `sysml-stdlib:` URIs. This provider fetches their content
    // from the server on demand. Harmless on desktop (where the server
    // resolves library files to real `file:` URIs instead).
    context.subscriptions.push(
        vscode.workspace.registerTextDocumentContentProvider('sysml-stdlib', {
            provideTextDocumentContent: async (uri): Promise<string> => {
                if (!client) {
                    return '';
                }
                const content = await client.sendRequest<string | null>(
                    'sysml/libraryContent',
                    { uri: uri.toString() },
                );
                return content ?? `// Standard library file not found: ${uri.toString()}`;
            },
        }),
    );

    // Register the sysml/status notification handler BEFORE start()
    // so notifications sent during initial document sync (which
    // happens inside start()) are never dropped.  Previously the
    // handler was registered inside start().then(), creating a race
    // where the server's sysml/status 'end' notification arrived
    // before the handler was in place — causing notifyServerParseDone
    // to never fire and the status bar to stay empty.
    client.onNotification('sysml/status', (params: SysMLStatusParams) => {
        if (params.state === 'begin' || params.state === 'progress') {
            const fileName = params.fileName && params.uri
                ? vscode.Uri.parse(params.uri).path.split('/').pop() || params.fileName
                : params.fileName;
            showParseProgress(fileName ?? params.message ?? 'Working');
        } else if (params.state === 'end') {
            hideParseProgress();
            // Re-trigger model fetch now that the server
            // has finished parsing this file.
            onServerParseDone?.(params.uri);
        }
    });

    const startTime = Date.now();
    client.start().then(
        () => {
            outputChannel.appendLine('SysML v2 language server started successfully');
            telemetry?.operation('language', 'start', 'success', Date.now() - startTime);
        },
        (err) => {
            telemetry?.operation('language', 'start', 'failure', Date.now() - startTime);
            telemetry?.error('language', 'start', 'start-failed');
            const msg = `Failed to start SysML language server: ${err}`;
            outputChannel.appendLine(msg);
            outputChannel.show(true);
            vscode.window.showErrorMessage(msg);
        }
    );

    // Restart command
    context.subscriptions.push(
        vscode.commands.registerCommand('sysml.restartServer', async () => {
            if (client) {
                const started = Date.now();
                try {
                    await client.stop();
                    await client.start();
                    telemetry?.operation('language', 'restart', 'success', Date.now() - started);
                    outputChannel.appendLine('Language server restarted');
                    vscode.window.showInformationMessage('SysML Language Server restarted.');
                } catch (error) {
                    telemetry?.operation('language', 'restart', 'failure', Date.now() - started);
                    telemetry?.error('language', 'restart', 'start-failed');
                    throw error;
                }
            }
        })
    );

    // Bridge command for CodeLens "N references" — converts raw JSON
    // arguments from the server into proper vscode types.
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'sysml.findReferences',
            (rawUri: string, rawPos: { line: number; character: number }) => {
                const uri = vscode.Uri.parse(rawUri);
                const pos = new vscode.Position(rawPos.line, rawPos.character);
                return vscode.commands.executeCommand(
                    'editor.action.findReferences',
                    uri,
                    pos
                );
            }
        )
    );

    return client;
}

/**
 * Stop the language server.
 */
export function stopLanguageClient(): PromiseLike<void> | undefined {
    if (!client) {
        return undefined;
    }
    return client.stop();
}

/**
 * Get the current language client instance (may be undefined if not started).
 */
export function getLanguageClient(): BaseLanguageClient | undefined {
    return client;
}
