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
import { dtosToSysMLElements, ModelExplorerProvider, ModelTreeItem } from '../explorer/modelExplorerProvider';
import { FeatureInspectorPanel } from '../panels/featureInspectorPanel';
import { LspModelProvider } from '../providers/lspModelProvider';
import type { SysMLElementDTO, SysMLModelResult } from '../providers/sysmlModelTypes';
import { convertModelElements } from '../visualization/core/modelSnapshot';
import { FeatureExplorerProvider } from '../explorer/featureExplorerProvider';
import { buildArchitectureGraph } from '../architecture/architectureGraph';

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
    let projectId = '01234567-89ab-4cde-8f01-23456789abcd';

    suiteSetup(async () => {
        child = fork(require('sysml-v2-lsp').serverPath, ['--node-ipc'], { silent: true });
        connection = createMessageConnection(new IPCMessageReader(child), new IPCMessageWriter(child));
        connection.onRequest('client/registerCapability', () => null);
        connection.onRequest('workspace/configuration', (params: { items: { section?: string }[] }) =>
            params.items.map(item => item.section === 'sysml.project' ? { projectId } : {}));
        connection.listen();
        await connection.sendRequest('initialize', {
            processId: process.pid, rootUri: null,
            capabilities: { workspace: { configuration: true } },
            workspaceFolders: [{ uri: 'file:///grammar-compatibility', name: 'Compatibility' }],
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

    function checkConsumers(elements: SysMLElementDTO[], uri: string): void {
        const source = flatten(elements);
        const explorer = flatten(dtosToSysMLElements(elements));
        const renderer = flatten(convertModelElements(elements) as SysMLElementDTO[]);
        assert.strictEqual(explorer.length, source.length);
        assert.strictEqual(renderer.length, source.length);
        for (let index = 0; index < source.length; index++) {
            const dto = source[index];
            assert.strictEqual(explorer[index].type, dto.type);
            assert.strictEqual(explorer[index].language, dto.language);
            assert.strictEqual(explorer[index].declaredName, dto.declaredName);
            assert.strictEqual(explorer[index].qualifiedName, dto.qualifiedName);
            assert.deepStrictEqual(Object.fromEntries(explorer[index].attributes), dto.attributes);
            assert.ok(new ModelTreeItem(explorer[index], vscode.Uri.parse(uri)).label);
            assert.strictEqual(renderer[index].type, dto.type);
            assert.strictEqual(renderer[index].language, dto.language);
            assert.strictEqual(renderer[index].declaredName, dto.declaredName);
            assert.strictEqual(renderer[index].qualifiedName, dto.qualifiedName);
            assert.deepStrictEqual(renderer[index].attributes, dto.attributes);
            assert.strictEqual(renderer[index].relationships.length, dto.relationships.length);
            for (let edge = 0; edge < dto.relationships.length; edge++) {
                for (const key of ['language', 'sourceId', 'targetId', 'symbolId', 'target', 'name'] as const) {
                    assert.strictEqual(explorer[index].relationships[edge][key], dto.relationships[edge][key]);
                    assert.strictEqual(renderer[index].relationships[edge][key], dto.relationships[edge][key]);
                }
            }
        }
    }

    test('conjugated ports retain typed feature labels and populate shared details', async () => {
        const uri = 'file:///compatibility053-ports.sysml';
        await open(uri, 'sysml', `package Ports053 {
            item def Fuel;
            port def P { in item incoming : Fuel [2..4]; out item outgoing : Fuel; }
            part def H { port p : ~P; }
        }`);
        const model = await provider.getModel(uri, ['elements', 'relationships', 'resolvedTypes']);
        checkConsumers(model.elements ?? [], uri);
        const all = dtosToSysMLElements(model.elements ?? []);
        const conjugate = flatten(all).find(element => element.type === 'conjugated');
        assert.ok(conjugate);
        const incoming = conjugate.children.find(element => element.name === 'incoming');
        assert.ok(incoming);
        assert.equal(new ModelTreeItem(incoming, vscode.Uri.parse(uri)).label,
            'incoming : Fuel [2..4]');
        const details = new FeatureExplorerProvider(provider);
        await details.selectElement(conjugate, vscode.Uri.parse(uri), all);
        const roots = details.getChildren();
        assert.ok(roots.some(item => item.contextValue === 'featureExplorer.header'));
        const leaves = roots.flatMap(item => details.getChildren(item));
        assert.ok(leaves.some(item => item.label === 'incoming : Fuel [2..4]'
            && item.description === 'out'));
    });

    test('packaged standard library resolves qualified scalar types', async () => {
        const uri = 'file:///compatibility053-library.sysml';
        const text = `package Library053 {
            attribute length : ScalarValues::Real;
            attribute enabled : ScalarValues::Boolean;
        }`;
        await open(uri, 'sysml', text);
        const model = await provider.getModel(uri, ['elements', 'relationships', 'diagnostics']);
        assert.ok(!model.diagnostics?.some(diagnostic =>
            diagnostic.code === 'unresolved-type'
            && /ScalarValues|Real|Boolean/.test(diagnostic.message)));
        const offset = text.indexOf('Real') + 1;
        const lines = text.slice(0, offset).split('\n');
        const hover = await connection.sendRequest('textDocument/hover', {
            textDocument: { uri },
            position: { line: lines.length - 1, character: lines[lines.length - 1].length },
        });
        assert.ok(hover, 'library hover must resolve from the installed package');
    });

    test('published library and alias-derived names retain own IDs over edits', async () => {
        for (const fixture of [
            {
                language: 'sysml', name: 'start',
                text: 'package Library054 { action def Test :> Actions::Action { '
                    + 'perform action :>> start; } }',
            },
            {
                language: 'sysml', name: 'original',
                text: 'package Alias054 { part def Base { part original; alias Alias for original; } '
                    + 'part def Test :> Base { part :>> Alias; } }',
            },
            {
                language: 'kerml', name: 'original',
                text: 'package Ker054 { classifier Base { feature original; alias Alias for original; } '
                    + 'classifier Test specializes Base { feature redefines Alias; } }',
            },
        ]) {
            const uri = `file:///naming054-${fixture.language}-${fixture.name}.${fixture.language}`;
            await open(uri, fixture.language, fixture.text);
            const model = await provider.getModel(uri, ['elements', 'relationships', 'diagnostics']);
            const elements = flatten(model.elements ?? []);
            const own = elements.find(element =>
                element.name === fixture.name && element.declaredName === null);
            assert.ok(own?.symbolId);
            const edge = model.relationships?.find(relationship =>
                relationship.type === 'redefinition' && relationship.sourceId === own.symbolId);
            assert.ok(edge?.targetId);
            assert.notStrictEqual(edge.targetId, own.symbolId);
            if (fixture.name === 'original') {
                assert.strictEqual(edge.targetId, elements.find(element =>
                    element.name === 'original' && element.declaredName === 'original')?.symbolId);
            } else {
                const library: { elements: { id: string; name: string; file: number }[]; files: string[] } =
                    JSON.parse(fs.readFileSync(path.join(path.dirname(require.resolve('sysml-v2-lsp')),
                        'sysml.library', '.sysml-library-model.json'), 'utf8'));
                const target = library.elements.find(element => element.id === edge.targetId);
                assert.strictEqual(target?.name, 'start');
                assert.strictEqual(target && library.files[target.file], 'Systems Library/Actions.sysml');
            }
            assert.ok(!model.diagnostics?.some(diagnostic =>
                diagnostic.code === 'unresolved-redefinition'
                || (diagnostic.code === 'unresolved-type' && diagnostic.message.includes('Alias'))));
            checkConsumers(model.elements ?? [], uri);
            await connection.sendNotification('textDocument/didChange', {
                textDocument: { uri, version: 2 },
                contentChanges: [{ text: `${fixture.text}\n// unrelated edit` }],
            });
            provider.invalidateCache(uri);
            const changed = await provider.getModel(uri, ['elements']);
            assert.ok(flatten(changed.elements ?? []).some(element =>
                element.symbolId === own.symbolId && element.name === own.name
                && element.declaredName === null));
        }
        const uri = 'file:///naming054-missing.sysml';
        await open(uri, 'sysml', 'package Missing054 { action def Test :> Actions::Action { '
            + 'perform action :>> trulyMissing; } part invalid : TrulyMissingType; }');
        const model = await provider.getModel(uri, ['diagnostics']);
        assert.ok(model.diagnostics?.some(diagnostic => diagnostic.code === 'unresolved-redefinition'
            && diagnostic.message.includes('trulyMissing')));
        assert.ok(model.diagnostics?.some(diagnostic => diagnostic.code === 'unresolved-type'
            && diagnostic.message.includes('TrulyMissingType')));
    });

    test('published alias IDs, metadata edges and outside-action successions reach consumers', async () => {
        const uri = 'file:///combined054.sysml';
        await open(uri, 'sysml', `package Combined054 {
            metadata def Note;
            part def Actual { part member; }
            alias A for Actual;
            part typed : A;
            part markedFirst; part markedSecond;
            metadata mark : Note about markedFirst, markedSecond;
            part def Steps { part a; then part b; then part c; }
            action def Work { first start; then action alpha; then action beta; then done; }
        }`);
        const model = await provider.getModel(uri, ['elements', 'relationships', 'activityDiagrams']);
        const elements = flatten(model.elements ?? []);
        const actual = elements.find(element => element.name === 'Actual');
        const typed = elements.find(element => element.name === 'typed');
        assert.ok(actual?.symbolId && typed?.symbolId);
        assert.ok(model.relationships?.some(edge => edge.type === 'alias'
            && edge.targetId === actual.symbolId));
        assert.ok(model.relationships?.some(edge => edge.type === 'typing'
            && edge.sourceId === typed.symbolId && edge.targetId === actual.symbolId));
        assert.strictEqual(model.relationships?.filter(edge => edge.type === 'annotation').length, 2);
        for (const [source, target] of [['a', 'b'], ['b', 'c']]) {
            assert.ok(model.relationships?.some(edge => edge.type === 'succession'
                && edge.source === source && edge.target === target && edge.sourceId && edge.targetId));
        }
        assert.deepStrictEqual(model.activityDiagrams?.find(diagram => diagram.name === 'Work')
            ?.flows.map(flow => `${flow.from}->${flow.to}`),
        ['start->alpha', 'alpha->beta', 'beta->done']);
        checkConsumers(model.elements ?? [], uri);
    });

    test('published binding, verification and alias endpoint changes reach consumers', async () => {
        const uri = 'file:///compatibility053-members.sysml';
        await open(uri, 'sysml', `package Members053 {
            requirement def R; requirement r : R;
            alias rr for r;
            verification def V;
            verification v : V { objective { verify rr; } }
            part a; part 'b-1';
            alias aa for a;
            binding named bind aa = 'b-1';
            connection c connect aa to 'b-1';
            allocation al allocate a to 'b-1';
        }`);
        const model = await provider.getModel(uri, ['elements', 'relationships', 'resolvedTypes']);
        const elements = flatten(model.elements ?? []);
        assert.equal(elements.find(element => element.name === 'V')?.type, 'verification def');
        assert.equal(elements.find(element => element.name === 'v')?.type, 'verification');
        assert.equal(elements.find(element => element.name === 'named')?.type, 'binding');
        const requirement = elements.find(element => element.name === 'r');
        assert.ok(requirement?.symbolId);
        assert.ok(model.relationships?.some(edge =>
            edge.type === 'verify' && edge.targetId === requirement.symbolId));
        for (const kind of ['binding', 'connection', 'allocation']) {
            assert.ok(model.relationships?.some(edge => edge.type === kind), kind);
        }
        const connection = model.relationships?.find(edge => edge.type === 'connection');
        assert.equal(connection?.sourcePath?.at(-1)?.targetId,
            elements.find(element => element.name === 'a')?.symbolId);
        assert.equal(connection?.targetPath?.at(-1)?.targetId,
            elements.find(element => element.name === 'b-1')?.symbolId);
        const graph = buildArchitectureGraph([{ uri, label: 'Members', version: model.version,
            elements: model.elements ?? [], relationships: model.relationships ?? [] }]);
        const edge = graph.edges.find(edge => edge.kind === 'connection');
        assert.ok(edge);
        assert.equal(graph.nodes.find(node => node.id === edge.source)?.name, 'a');
        assert.equal(graph.nodes.find(node => node.id === edge.target)?.name, 'b-1');
        checkConsumers(model.elements ?? [], uri);
    });

    test('released KerML prefixes, end/flow data and identities reach both consumers intact', async () => {
        const uri = 'file:///released-features.kerml';
        await open(uri, 'kerml', `package K {
            abstract class A { feature e1; feature e2; }
            class B specializes A;
            class S {
                in derived feature x : A [0..*] ordered nonunique;
                feature a : A; feature b : A;
                connector link from a to b;
                binding bound of a = b;
                succession order first a then b;
                flow transfer : A of payload : A from a.e1 to b.e2;
                out succession flow next from a.e2 to b.e1;
            }
            assoc Ends { const end feature own : A [1]; end feature other : A; }
        }`);
        const model = await provider.getModel(uri, ['elements', 'relationships']);
        const elements = flatten(model.elements ?? []);
        const x = elements.find(e => e.name === 'x');
        assert.strictEqual(x?.attributes.direction, 'in');
        assert.strictEqual(x?.attributes.modifier, 'derived');
        assert.strictEqual(x?.attributes.multiplicity, '0..*');
        assert.strictEqual(x?.attributes.ordered, true);
        assert.strictEqual(x?.attributes.nonunique, true);
        assert.strictEqual(elements.find(e => e.name === 'own')?.attributes.modifier, 'const, end');
        const flow = elements.find(e => e.name === 'transfer');
        assert.strictEqual(flow?.attributes.flowType, 'A');
        assert.strictEqual(flow?.attributes.flowSource, 'a.e1');
        assert.strictEqual(flow?.attributes.flowTarget, 'b.e2');
        assert.ok(elements.find(e => e.name === 'B')?.relationships.some(e => e.targetId));
        for (const type of ['connection', 'binding', 'succession', 'flow']) {
            assert.ok(model.relationships?.some(e => e.type === type && e.language === 'kerml'), type);
        }
        checkConsumers(model.elements ?? [], uri);
    });

    test('released event, individual, case and rendering kinds retain names, children and references', async () => {
        const uri = 'file:///released-features.sysml';
        await open(uri, 'sysml', `package P {
            occurrence def O;
            individual def I :> O { attribute owned; }
            individual inst : I;
            part source { event occurrence sent; }
            event occurrence references source.sent;
            case def C { attribute member; }
            case c : C;
            rendering def R;
            rendering r : R;
            view def V { render r; }
        }`);
        const model = await provider.getModel(uri, ['elements', 'relationships']);
        const elements = flatten(model.elements ?? []);
        for (const [name, type] of [
            ['I', 'occurrence def'], ['inst', 'occurrence'], ['C', 'case def'],
            ['c', 'case'], ['r', 'rendering'], ['sent', 'event occurrence'],
        ]) assert.ok(elements.some(e => e.name === name && e.type === type), `${name}: ${type}`);
        assert.ok(elements.find(e => e.name === 'I')?.children.some(e => e.name === 'owned'));
        assert.ok(elements.find(e => e.name === 'C')?.children.some(e => e.name === 'member'));
        assert.ok(elements.some(e => e.type === 'event occurrence'
            && e.relationships.some(r => r.type === 'referenceSubsetting' && r.target === 'source.sent')));
        assert.ok(elements.find(e => e.name === 'V')?.children.some(e =>
            e.type === 'rendering' && e.declaredName === null));
        checkConsumers(model.elements ?? [], uri);
    });

    test('assert/satisfy usages and nested portions retain metadata, ownership and resolved targets', async () => {
        const uri = 'file:///grammar-compatibility/members.sysml';
        await open(uri, 'sysml', `package P {
            constraint def CoD;
            requirement def RD {
                assume constraint assumed : CoD;
                require constraint required : CoD;
            }
            part vehicle {
                requirement r : RD;
                assert satisfy r by vehicle;
                assert constraint checked : CoD;
                satisfy requirement named : RD by vehicle;
                timeslice phase { snapshot instant; }
            }
        }`);
        const model = await provider.getModel(uri, ['elements', 'relationships', 'diagnostics']);
        const elements = flatten(model.elements ?? []);
        const named = (name: string) => {
            const found = elements.find(element => element.name === name);
            assert.ok(found, `Missing ${name}`);
            return found;
        };
        assert.strictEqual(named('checked').type, 'assert constraint');
        assert.strictEqual(named('assumed').type, 'requirement constraint');
        assert.strictEqual(named('assumed').attributes.requirementKind, 'assumption');
        assert.strictEqual(named('required').attributes.requirementKind, 'requirement');
        assert.strictEqual(named('named').type, 'satisfy requirement');
        assert.strictEqual(named('phase').type, 'occurrence');
        assert.strictEqual(named('phase').attributes.modifier, 'timeslice');
        assert.strictEqual(named('instant').attributes.modifier, 'snapshot');
        assert.ok(named('phase').children.some(element => element.symbolId === named('instant').symbolId));
        assert.ok(model.relationships?.some(edge =>
            edge.type === 'satisfy' && edge.targetId === named('r').symbolId));
        checkConsumers(model.elements ?? [], uri);

        await connection.sendNotification('textDocument/didChange', {
            textDocument: { uri, version: 2 },
            contentChanges: [{ text: 'package P { part vehicle { snapshot replacement; } }' }],
        });
        provider.invalidateCache(uri);
        const changed = await provider.getModel(uri, ['elements', 'relationships']);
        assert.strictEqual(changed.version, 2);
        assert.ok(!flatten(changed.elements ?? []).some(element => element.name === 'checked'));
        assert.strictEqual(flatten(changed.elements ?? []).find(element =>
            element.name === 'replacement')?.attributes.modifier, 'snapshot');
        assert.ok(!changed.relationships?.some(edge => edge.type === 'satisfy'));
    });

    test('project-ID changes refresh satisfy identities without changing document text or satisfaction', async () => {
        const uri = 'file:///grammar-compatibility/project.sysml';
        await open(uri, 'sysml', 'package P { requirement r; part p { satisfy r by p; } }');
        const scopes = ['elements', 'relationships', 'diagnostics'] as const;
        const before = await provider.getModel(uri, [...scopes]);
        const oldRequirement = flatten(before.elements ?? []).find(element => element.name === 'r');
        assert.ok(oldRequirement?.symbolId);
        assert.ok(before.relationships?.some(edge => edge.type === 'satisfy'
            && edge.targetId === oldRequirement.symbolId));
        projectId = 'fedcba98-7654-4cde-8f01-23456789abcd';
        await connection.sendNotification('workspace/didChangeConfiguration', { settings: {} });
        const deadline = Date.now() + 15000;
        do {
            const current = await connection.sendRequest<SysMLModelResult>('sysml/model', {
                textDocument: { uri }, scope: [...scopes],
            });
            if (flatten(current.elements ?? []).find(element => element.name === 'r')
                ?.symbolId !== oldRequirement.symbolId) break;
            await new Promise(resolve => setTimeout(resolve, 50));
        } while (Date.now() < deadline);
        provider.invalidateCache(uri);
        const current = await provider.getModel(uri, [...scopes]);
        const requirement = flatten(current.elements ?? []).find(element => element.name === 'r');
        assert.ok(requirement?.symbolId);
        assert.notStrictEqual(requirement.symbolId, oldRequirement.symbolId);
        assert.strictEqual(current.version, before.version);
        assert.ok(current.relationships?.some(edge => edge.type === 'satisfy'
            && edge.targetId === requirement.symbolId));
        assert.ok(!current.diagnostics?.some(diagnostic =>
            /'r'.*not satisfied by any element/.test(diagnostic.message)));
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
