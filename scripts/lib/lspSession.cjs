'use strict';
/**
 * Minimal headless client for the sysml-v2-lsp server, shared by the diagram
 * scripts (fixture capture, preview server, notation sheet).
 *
 * Usage:
 *   const session = await startLspSession(workspaceRoot);
 *   const model = await session.model(absPath, ['elements', 'relationships']);
 *   await session.close();
 */
const fs = require('node:fs');
const { fork } = require('node:child_process');
const rpc = require('vscode-jsonrpc/node');
const { URI } = require('vscode-uri');

const ALL_SCOPES = ['elements', 'relationships', 'sequenceDiagrams', 'activityDiagrams',
    'resolvedTypes', 'diagnostics'];

async function startLspSession(workspaceRoot) {
    const child = fork(require('sysml-v2-lsp').serverPath, ['--node-ipc'], { silent: true });
    const connection = rpc.createMessageConnection(
        new rpc.IPCMessageReader(child), new rpc.IPCMessageWriter(child));
    connection.onRequest('workspace/configuration', ({ items }) => items.map(() => ({})));
    connection.onRequest('client/registerCapability', () => null);
    connection.onNotification(() => undefined);
    connection.listen();
    const rootUri = URI.file(workspaceRoot).toString();
    await connection.sendRequest('initialize', {
        processId: process.pid, rootUri,
        workspaceFolders: [{ uri: rootUri, name: 'SysML' }],
        capabilities: { workspace: { configuration: true } },
    });
    await connection.sendNotification('initialized', {});
    const opened = new Map();

    async function open(filePath) {
        const uri = URI.file(filePath).toString();
        const text = fs.readFileSync(filePath, 'utf8');
        if (opened.get(uri) === text) return uri;
        const version = (opened.has(uri) ? 2 : 1);
        if (opened.has(uri)) {
            await connection.sendNotification('textDocument/didChange', {
                textDocument: { uri, version }, contentChanges: [{ text }],
            });
        } else {
            await connection.sendNotification('textDocument/didOpen', {
                textDocument: { uri, languageId: filePath.endsWith('.kerml') ? 'kerml' : 'sysml', version, text },
            });
        }
        opened.set(uri, text);
        return uri;
    }

    return {
        open,
        async model(filePath, scope = ALL_SCOPES) {
            const uri = await open(filePath);
            return connection.sendRequest('sysml/model', { textDocument: { uri }, scope });
        },
        async close() {
            try {
                await connection.sendRequest('shutdown');
                await connection.sendNotification('exit');
            } catch {
                // The server may already be gone.
            }
            connection.dispose();
            child.kill();
        },
    };
}

module.exports = { startLspSession, ALL_SCOPES };
