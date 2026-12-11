import * as assert from 'assert';
import { ChildProcess, fork } from 'child_process';
import { once } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import {
    createMessageConnection, IPCMessageReader, IPCMessageWriter, MessageConnection,
} from 'vscode-jsonrpc/node';
import type { BaseLanguageClient } from 'vscode-languageclient';
import { ModelExplorerProvider } from '../explorer/modelExplorerProvider';
import { FeatureInspectorPanel } from '../panels/featureInspectorPanel';
import { LspModelProvider } from '../providers/lspModelProvider';
import type { SysMLElementDTO, SysMLModelResult } from '../providers/sysmlModelTypes';

const kermlText = 'package K { class T; feature x[0..*] : T; }';
const sysmlText = 'package P { part def T; part def Owner { alias Local for P::T; '
    + 'part p[2..5] : T; } connection def C { '
    + 'end out cross : T [0..1] ordered part own : T [1]; } }';

function flatten<T extends { children: T[] }>(elements: readonly T[]): T[] {
    return elements.flatMap(element => [element, ...flatten(element.children)]);
}

suite('Shared model language features', () => {
    test('Feature Inspector requests resolved types for an active KerML editor', async function () {
        if (!Reflect.get(vscode, '_isMock')) return this.skip();
        const descriptor = Object.getOwnPropertyDescriptor(vscode.window, 'activeTextEditor');
        assert.ok(descriptor);
        const document = await vscode.workspace.openTextDocument({ language: 'kerml', content: kermlText });
        const requests: string[] = [];
        const provider = new LspModelProvider({
            sendRequest: async (_method: string, params: { textDocument: { uri: string } }) => {
                requests.push(params.textDocument.uri);
                return { version: 1, elements: [], resolvedTypes: {}, stats: { totalElements: 0 } };
            },
        } as BaseLanguageClient);
        try {
            Object.defineProperty(vscode.window, 'activeTextEditor', {
                configurable: true, value: {
                    document, selection: new vscode.Selection(0, 0, 0, 0),
                },
            });
            FeatureInspectorPanel.createOrShow(vscode.Uri.parse('file:///extension'), provider);
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            assert.deepStrictEqual(requests, [document.uri.toString()]);
        } finally {
            FeatureInspectorPanel.currentPanel?.dispose();
            Object.defineProperty(vscode.window, 'activeTextEditor', descriptor);
        }
    });
});

suite('Installed LSP model language compatibility', function () {
    this.timeout(60000);
    let child: ChildProcess;
    let connection: MessageConnection;
    let provider: LspModelProvider;

    suiteSetup(async () => {
        child = fork(require('sysml-v2-lsp').serverPath, ['--node-ipc'], { silent: true });
        connection = createMessageConnection(new IPCMessageReader(child), new IPCMessageWriter(child));
        connection.onRequest('client/registerCapability', () => null);
        connection.onRequest('workspace/configuration', (params: { items: unknown[] }) =>
            params.items.map(() => ({})));
        connection.listen();
        await connection.sendRequest('initialize', {
            processId: process.pid, rootUri: null, capabilities: {}, workspaceFolders: [],
        });
        await connection.sendNotification('initialized', {});
        provider = new LspModelProvider({
            sendRequest: (method: string, params: unknown) => connection.sendRequest(method, params),
        } as BaseLanguageClient);
    });

    suiteTeardown(async () => {
        try {
            if (connection && child?.exitCode === null) {
                await connection.sendRequest('shutdown');
                const exited = once(child, 'exit');
                await connection.sendNotification('exit');
                const [code] = await exited;
                assert.strictEqual(code, 0);
            }
        } finally {
            connection?.dispose();
            if (child?.exitCode === null) child.kill();
        }
    });

    async function open(uri: string, languageId: string, text: string): Promise<void> {
        await connection.sendNotification('textDocument/didOpen', {
            textDocument: { uri, languageId, text, version: 1 },
        });
        provider.invalidateCache(uri);
    }

    test('KerML open, change and reopen reach the model provider and explorer', async () => {
        const uri = 'file:///language-compatibility.kerml';
        await open(uri, 'kerml', kermlText);
        let model = await provider.getModel(uri, ['elements']);
        assert.strictEqual(flatten(model.elements ?? []).find(e => e.name === 'T')?.type, 'class');
        assert.strictEqual(flatten(model.elements ?? []).find(e => e.name === 'x')
            ?.attributes.multiplicity, '0..*');

        await connection.sendNotification('textDocument/didChange', {
            textDocument: { uri, version: 2 },
            contentChanges: [{ text: kermlText.replace('x[0..*]', 'changed[2..5]') }],
        });
        provider.invalidateCache(uri);
        model = await provider.getModel(uri, ['elements']);
        assert.strictEqual(model.version, 2);
        assert.strictEqual(flatten(model.elements ?? []).find(e => e.name === 'changed')
            ?.attributes.multiplicity, '2..5');

        await connection.sendNotification('textDocument/didClose', { textDocument: { uri } });
        await open(uri, 'kerml', kermlText.replace('x[0..*]', 'reopened[1]'));
        const explorer = new ModelExplorerProvider(provider);
        const modelDocument = {
            uri: vscode.Uri.parse(uri), languageId: 'kerml',
            fileName: 'language-compatibility.kerml', isClosed: false,
        } as vscode.TextDocument;
        await explorer.loadDocument(modelDocument);
        const elements = flatten(explorer.getAllElements());
        assert.ok(elements.some(e => e.name === 'T' && e.type === 'class'));
        assert.strictEqual(elements.find(e => e.name === 'reopened')?.attributes.get('multiplicity'), '1');
        assert.ok(!elements.some(e => e.name === 'changed'));
    });

    test('SysML end ownership, nested aliases and multiplicity survive model conversion', async () => {
        const uri = 'file:///language-compatibility.sysml';
        await open(uri, 'sysml', sysmlText);
        const model = await provider.getModel(uri, ['elements']);
        const elements = flatten(model.elements ?? []);
        assert.strictEqual(elements.find(e => e.name === 'p')?.attributes.multiplicity, '2..5');
        assert.strictEqual(elements.find(e => e.name === 'own')?.attributes.multiplicity, '1');
        assert.ok(elements.some(e => e.name === 'Local' && e.type === 'alias'));
        assert.ok(!elements.some(e => e.name === 'cross'));
        assert.ok(elements.every(e => Reflect.get(e, 'vscodeRange') instanceof vscode.Range));
    });
});

suite('VS Code language-mode routing', function () {
    this.timeout(90000);
    let folder: string;
    let getLanguageClient: typeof import('../lsp/client').getLanguageClient;

    suiteSetup(async function () {
        if (Reflect.get(vscode, '_isMock')) return this.skip();
        ({ getLanguageClient } = require('../lsp/client'));
        folder = fs.mkdtempSync(path.join(os.tmpdir(), 'sysml-language-routing-'));
        const extension = vscode.extensions.getExtension('JamieD.sysml-v2-support');
        assert.ok(extension);
        await extension.activate();
    });

    suiteTeardown(async () => {
        if (folder) {
            await vscode.commands.executeCommand('workbench.action.closeAllEditors');
            await fs.promises.rm(folder, { recursive: true, maxRetries: 10, retryDelay: 100 });
        }
    });

    async function openFile(name: string, text: string): Promise<vscode.TextDocument> {
        const file = path.join(folder, name);
        fs.writeFileSync(file, text);
        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
        await vscode.window.showTextDocument(document, { preview: false });
        return document;
    }

    async function modelFor(document: vscode.TextDocument): Promise<SysMLElementDTO[]> {
        const client = getLanguageClient();
        assert.ok(client);
        await client.start();
        const deadline = Date.now() + 30000;
        do {
            // A standard provider request flushes document sync through the actual selector.
            await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', document.uri);
            const model = await client.sendRequest<SysMLModelResult>('sysml/model', {
                textDocument: { uri: document.uri.toString() }, scope: ['elements'],
            });
            if (model.version === document.version && model.elements?.length) {
                return flatten(model.elements);
            }
            await new Promise(resolve => setTimeout(resolve, 100));
        } while (Date.now() < deadline);
        assert.fail(`No synchronized model for ${document.uri.toString()}`);
    }

    test('file associations, editing, formatting and reopen preserve KerML', async () => {
        let document = await openFile('routing.kerml', kermlText);
        assert.strictEqual(document.languageId, 'kerml');
        assert.ok((await modelFor(document)).some(e => e.name === 'T' && e.type === 'class'));
        const edit = new vscode.WorkspaceEdit();
        edit.replace(document.uri, new vscode.Range(document.positionAt(0),
            document.positionAt(document.getText().length)), kermlText.replace('x[0..*]', 'updated[2..5]'));
        assert.ok(await vscode.workspace.applyEdit(edit));
        assert.ok(await document.save());
        assert.strictEqual((await modelFor(document)).find(e => e.name === 'updated')
            ?.attributes.multiplicity, '2..5');
        const formatted = await vscode.commands.executeCommand<vscode.TextEdit[]>(
            'vscode.executeFormatDocumentProvider', document.uri, { tabSize: 4, insertSpaces: true });
        assert.ok(formatted?.length, 'KerML formatting provider must be registered');
        const tabs = vscode.window.tabGroups.all.flatMap(group => group.tabs).filter(tab =>
            tab.input instanceof vscode.TabInputText
                && tab.input.uri.toString() === document.uri.toString());
        assert.ok(tabs.length, 'KerML editor tab must exist');
        assert.ok(await vscode.window.tabGroups.close(tabs), 'KerML editor tab must close');
        assert.ok(!vscode.window.tabGroups.all.flatMap(group => group.tabs).some(tab =>
            tab.input instanceof vscode.TabInputText
                && tab.input.uri.toString() === document.uri.toString()));
        // VS Code can retain hidden documents; the IPC suite covers didClose/didOpen.
        document = await vscode.workspace.openTextDocument(document.uri);
        await vscode.window.showTextDocument(document);
        assert.strictEqual(document.languageId, 'kerml');
        assert.ok((await modelFor(document)).some(e => e.name === 'updated'));
    });

    test('explicit language-mode overrides beat filenames in both directions', async () => {
        let document = await openFile('override.kerml', 'package P { part def SysMLOnly; }');
        document = await vscode.languages.setTextDocumentLanguage(document, 'sysml');
        assert.ok((await modelFor(document)).some(e => e.name === 'SysMLOnly' && e.type === 'part def'));
        document = await openFile('override.sysml', kermlText);
        document = await vscode.languages.setTextDocumentLanguage(document, 'kerml');
        assert.ok((await modelFor(document)).some(e => e.name === 'T' && e.type === 'class'));
    });

    test('SysML keeps its association and migrated model attributes', async () => {
        const document = await openFile('routing.sysml', sysmlText);
        assert.strictEqual(document.languageId, 'sysml');
        const elements = await modelFor(document);
        assert.strictEqual(elements.find(e => e.name === 'own')?.attributes.multiplicity, '1');
        assert.strictEqual(elements.find(e => e.name === 'p')?.attributes.multiplicity, '2..5');
        assert.ok(elements.some(e => e.name === 'Local' && e.type === 'alias'));
    });
});
