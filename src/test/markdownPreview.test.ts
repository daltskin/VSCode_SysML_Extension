import * as assert from 'assert';
import * as fs from 'fs';
import MarkdownIt from 'markdown-it';
import * as path from 'path';
import * as ts from 'typescript';
import * as vm from 'vm';
import * as vscode from 'vscode';
import { URI, Utils } from 'vscode-uri';
import { DiagramCache } from '../markdown/diagramCache';
import { findExportFences, replaceExportFences } from '../markdown/exportDiagrams';
import { escapeHtml, parseFence, resolveModelUri } from '../markdown/fenceParser';
import { installMarkdownPlugin } from '../markdown/markdownItPlugin';
import { isModelDocument } from '../modelLanguage';
import { assertSafeOutputPath, openPreviewModel } from '../markdown/modelAccess';
import { SysMLElementDTO, SysMLModelResult } from '../providers/sysmlModelTypes';
import { ModelIndex } from '../diagram/model/modelIndex';
import { markdownGraph, markdownView } from '../markdown/markdownView';
import { pollForResult } from './helpers/integrationHelper';

const element = (name: string, type = 'part', attributes = {}): SysMLElementDTO => ({
    name, type, attributes, children: [], relationships: [],
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
});

suite('Markdown diagram fences', () => {
    test('ordinary Markdown activation defers the host until a command or model needs it', async () => {
        const source = ts.createSourceFile('extension.ts',
            fs.readFileSync(path.join(__dirname, '../../src/extension.ts'), 'utf8'),
            ts.ScriptTarget.Latest, true);
        const activation = source.statements.find(statement => ts.isFunctionDeclaration(statement)
            && statement.name?.text === 'activate');
        assert.ok(activation);
        const commands = new Map<string, (...args: unknown[]) => unknown>();
        let initialized = 0;
        let started = 0;
        let mcpRegistrations = 0;
        const registrations = {
            registerCommand: (name: string, handler: (...args: unknown[]) => unknown) => {
                commands.set(name, handler);
                return { dispose: () => commands.delete(name) };
            },
            executeCommand: (name: string, ...args: unknown[]) => commands.get(name)?.(...args),
        };
        const disposable = { dispose: () => undefined };
        const scope = {
            isModelDocument,
            exports: {} as { activate: (context: unknown) => { ready: () => Promise<void> } },
            vscode: { commands: registrations, env: { uiKind: 1 }, UIKind: { Desktop: 1 },
                workspace: { textDocuments: [{ languageId: 'markdown' }], onDidOpenTextDocument: () => disposable },
                window: { registerTreeDataProvider: () => disposable, onDidChangeActiveTextEditor: () => disposable } },
            registerMcpServer: async () => { mcpRegistrations++; },
            registerMarkdownPreview: (_context: unknown, _provider: unknown, ready: () => Promise<void>) => ({ ready }),
            initializeSysML: () => {
                initialized++;
                registrations.registerCommand('sysml.test', (...args) => args);
            },
            getLanguageClient: () => ({ start: async () => { started++; } }),
            enabledOriginal: () => undefined,
            warnAboutOriginal: async () => undefined,
        };
        vm.runInNewContext(ts.transpileModule(activation.getText(source), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        }).outputText, scope);
        const api = scope.exports.activate({ subscriptions: [],
            extension: { packageJSON: { contributes: { commands: [{ command: 'sysml.test' }] } } } });
        assert.strictEqual(initialized, 0);
        assert.strictEqual(started, 0);
        assert.strictEqual(mcpRegistrations, 1);
        assert.deepStrictEqual(registrations.executeCommand('sysml.test', 'argument'), ['argument']);
        assert.strictEqual(initialized, 1);
        await api.ready();
        assert.strictEqual(initialized, 1);
        assert.strictEqual(started, 1);
        assert.strictEqual(mcpRegistrations, 1);
    });
    test('activation stays idle and warns while the original extension is enabled', () => {
        const source = ts.createSourceFile('extension.ts',
            fs.readFileSync(path.join(__dirname, '../../src/extension.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
        const activation = source.statements.find(statement => ts.isFunctionDeclaration(statement)
            && statement.name?.text === 'activate');
        assert.ok(activation);
        const warned: unknown[] = [];
        let touched = 0;
        const original = { id: 'JamieD.sysml-v2-support' };
        const scope = {
            exports: {} as { activate: (context: unknown) => unknown },
            enabledOriginal: () => original,
            warnAboutOriginal: async (extension: unknown) => { warned.push(extension); },
            registerMcpServer: async () => { touched++; },
            registerMarkdownPreview: () => { touched++; },
            initializeSysML: () => { touched++; },
            vscode: { env: { uiKind: 1 }, UIKind: { Desktop: 1 } },
        };
        vm.runInNewContext(ts.transpileModule(activation.getText(source), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        }).outputText, scope);
        assert.strictEqual(scope.exports.activate({ subscriptions: [] }), undefined);
        assert.deepStrictEqual(warned, [original]);
        assert.strictEqual(touched, 0, 'no commands, server or preview are registered');
    });

    test('export rejects symlink files and directory components before writing', async function () {
        if (!(vscode as unknown as { _isMock?: boolean })._isMock) { this.skip(); }
        const originalStat = vscode.workspace.fs.stat;
        const originalJoin = vscode.Uri.joinPath;
        try {
            vscode.Uri.joinPath = (base, ...segments) => Utils.joinPath(URI.from(base), ...segments);
            for (const linked of ['/work/copy.diagrams', '/work/copy.diagrams/diagram-1.svg']) {
                vscode.workspace.fs.stat = async uri => ({
                    type: uri.path === linked ? vscode.FileType.SymbolicLink : vscode.FileType.Directory,
                    size: 0, ctime: 0, mtime: 0,
                });
                await assert.rejects(assertSafeOutputPath(URI.file('/work/copy.diagrams/diagram-1.svg')),
                    /Symbolic links/);
            }
        } finally {
            vscode.workspace.fs.stat = originalStat;
            vscode.Uri.joinPath = originalJoin;
        }
    });
    test('large-model fallback bypasses only size limits, never symbolic-link checks', async function () {
        if (!(vscode as unknown as { _isMock?: boolean })._isMock) { this.skip(); }
        const originalFolder = vscode.workspace.getWorkspaceFolder;
        const originalStat = vscode.workspace.fs.stat;
        const originalOpen = vscode.workspace.openTextDocument;
        const originalJoin = vscode.Uri.joinPath;
        const folder = { uri: URI.parse('vscode-remote://host/workspace'), name: 'workspace', index: 0 };
        let linked = false;
        try {
            vscode.Uri.joinPath = (base, ...segments) => Utils.joinPath(URI.from(base), ...segments);
            vscode.workspace.getWorkspaceFolder = () => folder;
            vscode.workspace.fs.stat = async () => ({ type: linked ? vscode.FileType.SymbolicLink : vscode.FileType.File,
                size: 3 * 1024 * 1024, ctime: 0, mtime: 0 });
            vscode.workspace.openTextDocument = async () => ({ getText: () => 'model' }) as vscode.TextDocument;
            const uri = URI.parse('vscode-remote://host/workspace/models/example.sysml');
            await assert.rejects(openPreviewModel(uri), /previewBytes.*internal safety guard/);
            assert.strictEqual((await openPreviewModel(uri, false)).getText(), 'model');
            linked = true;
            await assert.rejects(openPreviewModel(uri, false), /Symbolic links/);
        } finally {
            vscode.workspace.getWorkspaceFolder = originalFolder;
            vscode.workspace.fs.stat = originalStat;
            vscode.workspace.openTextDocument = originalOpen;
            vscode.Uri.joinPath = originalJoin;
        }
    });
    test('exports only actual SysML fences and preserves ordinary Markdown and CRLF', () => {
        const source = '# Model\r\n\r\n```sysmlv2-view\r\nmodel: a.sysml\r\n```\r\n\r\n```typescript\r\nlet example = 1;\r\n```\r\n';
        const fences = findExportFences(source);
        assert.strictEqual(fences.length, 1);
        const output = replaceExportFences(source, fences, ['demo.diagrams/diagram-1.svg']);
        assert.ok(output.includes('![SysML diagram 1](<demo.diagrams/diagram-1.svg>)\r\n'));
        assert.ok(output.includes('```typescript\r\nlet example = 1;'));
        assert.ok(!output.includes('sysmlv2-view'));
    });
    test('export preserves bullet, numbered, and quoted list containers', () => {
        for (const prefix of ['- ', '1. ', '> - ', '> > 1. ']) {
            const continuation = prefix.replace(/[^> ]/g, ' ');
            const source = `${prefix}\`\`\`sysmlv2-view\n${continuation}model: a.sysml\n${continuation}\`\`\`\n`;
            const fences = findExportFences(source);
            assert.strictEqual(fences.length, 1);
            const result = replaceExportFences(source, fences, ['demo/1.svg']);
            assert.ok(result.startsWith(`${prefix}![SysML diagram 1]`), result);
            assert.ok(new MarkdownIt().parse(result, {}).some(token => token.type.endsWith('list_open')));
        }
    });
    test('accepts quoted paths and comments', () => {
        assert.deepStrictEqual(parseFence('model: "../Camera Example/Camera.sysml"\nview: SequenceView # view'), {
            model: '../Camera Example/Camera.sysml', view: 'SequenceView',
        });
    });

    test('accepts a layout direction and spacing, and only their known values', () => {
        assert.deepStrictEqual(parseFence('model: a.sysml\nview: overview\ndirection: down\nspacing: compact'), {
            model: 'a.sysml', view: 'overview', direction: 'down', spacing: 'compact',
        });
        assert.throws(() => parseFence('model: a.sysml\ndirection: up'));
        assert.throws(() => parseFence('model: a.sysml\nspacing: huge'));
        assert.deepStrictEqual(parseFence('model: a.sysml\nwrap: true\npack: false'), { model: 'a.sysml', view: undefined, wrap: 'true', pack: 'false' });
        assert.throws(() => parseFence('model: a.sysml\nwrap: yes'));
    });

    test('rejects missing, unknown, duplicate, non-scalar, alias and tagged fields', () => {
        for (const source of [
            '', 'view: demo', 'model: a.sysml\nextra: true',
            'model: a.sysml\nmodel: b.sysml', 'model: [a.sysml]',
            'model: *alias', 'model: !!str a.sysml', 'model: a.sysml\ndiagram: sequence',
        ]) assert.throws(() => parseFence(source), source);
    });

    test('escapes HTML and attribute-breaking model text', () => {
        assert.strictEqual(escapeHtml('<script a="x">&\'</script>'),
            '&lt;script a=&quot;x&quot;&gt;&amp;&#39;&lt;/script&gt;');
    });

    test('resolves paths inside workspace roots and rejects escapes across schemes', () => {
        const original = vscode.Uri.joinPath;
        if ((vscode as unknown as { _isMock?: boolean })._isMock) {
            vscode.Uri.joinPath = (base, ...segments) => Utils.joinPath(URI.from(base), ...segments);
        }
        try {
            const source = vscode.Uri.from({ scheme: 'vscode-remote', authority: 'ssh-remote+test', path: '/work/docs/model.md' });
            const root = vscode.Uri.from({ scheme: source.scheme, authority: source.authority, path: '/work' });
            assert.strictEqual(resolveModelUri('../a.sysml', source, [root]).path, '/work/a.sysml');
            for (const path of ['../../a.sysml', '/work/a.sysml', 'https://host/a.sysml',
                '../a.txt', '..\\a.sysml', '../%2e%2e/a.sysml', '../a.sysml?query', '../a.sysml#fragment']) {
                assert.throws(() => resolveModelUri(path, source, [root]), path);
            }
            assert.throws(() => resolveModelUri('../a.sysml', source, [vscode.Uri.file('/work')]));
        } finally { vscode.Uri.joinPath = original; }
    });

    test('a fence shows a view usage, an element\'s standard view, or a standard view kind', () => {
        const fixture = path.join(__dirname, '../../src/test/fixtures/navigation/call-behaviors.sysml.lsp.json');
        const model = JSON.parse(fs.readFileSync(fixture, 'utf8')) as SysMLModelResult;
        const index = new ModelIndex(model, ['file:///work/calls.sysml']);
        assert.strictEqual(markdownView(index, 'overview').id, 'Views::overview', 'a view usage by name');
        assert.strictEqual(markdownView(index, 'Views::overview').id, 'Views::overview', 'or qualified');
        assert.strictEqual(markdownView(index, 'Brake').id, 'auto:actionFlow:CallTest::Brake', 'an element: its standard view');
        assert.strictEqual(markdownView(index, 'CallTest::Drive::emergency').id, 'auto:actionFlow:CallTest::Drive::emergency');
        assert.strictEqual(markdownView(index, 'ActionFlowView').id, 'auto:actionFlow:CallTest::Brake', 'a kind: the first with something inside');
        const whole = markdownView(index, undefined, 'calls.sysml');
        assert.strictEqual(whole.kind, 'general');
        assert.deepStrictEqual(whole.exposes.map(e => e.targetId), ['CallTest', 'Views'], 'without a view: the whole file');
        assert.strictEqual(markdownView(index, 'GeneralView', 'calls.sysml').name, 'calls');
        assert.throws(() => markdownView(index, 'SequenceView'), /not supported yet/);
        assert.throws(() => markdownView(index, 'NotAView'), /View not found/);
    });

    test('same-named views must be qualified', () => {
        const pkg = (name: string): SysMLElementDTO => ({ ...element(name, 'package'), children: [element('overview', 'view')] });
        const index = new ModelIndex({ version: 1, elements: [pkg('First'), pkg('Second')] }, ['file:///work/a.sysml']);
        assert.throws(() => markdownView(index, 'overview'), /qualify the name/);
        assert.strictEqual(markdownView(index, 'First::overview').id, 'First::overview');
    });

    test('the graph of a fence is the diagram graph of the document-style pipeline', () => {
        const fixture = path.join(__dirname, '../../src/test/fixtures/navigation/call-behaviors.sysml.lsp.json');
        const model = JSON.parse(fs.readFileSync(fixture, 'utf8')) as SysMLModelResult;
        const { graph, title } = markdownGraph(model, 'file:///work/calls.sysml', 'Drive');
        assert.strictEqual(title, 'Drive');
        assert.ok(JSON.stringify(graph).includes('CallTest::Drive::brake'), 'the action flow of Drive');
    });
});

suite('Markdown diagram cache', () => {
    test('coalesces edits into one active load and retains unchanged Markdown dependencies', async () => {
        let loads = 0;
        const pending: ((value: string) => void)[] = [];
        const cache = new DiagramCache(() => {
            loads++;
            return new Promise<string>(resolve => pending.push(resolve));
        }, () => undefined);
        try {
            cache.lookup('model', 1, 'one.md');
            await Promise.resolve();
            for (let version = 2; version <= 101; version++) cache.invalidate('model', version);
            await new Promise(resolve => setTimeout(resolve, 120));
            assert.strictEqual(loads, 1);
            pending[0]('obsolete');
            await new Promise(resolve => setTimeout(resolve, 0));
            assert.strictEqual(loads, 2);
            pending[1]('current');
            await new Promise(resolve => setTimeout(resolve, 0));
            cache.retainMarkdown('one.md', new Set(['model']));
            assert.strictEqual(cache.lookup('model', 101, 'one.md').value, 'current');
            assert.strictEqual(loads, 2);
            cache.retainMarkdown('one.md', new Set());
            assert.strictEqual(cache.lookup('model', 101, 'one.md').state, 'loading');
        } finally { cache.dispose(); }
    });
    test('bounds active models without causing an eviction-refresh loop', async () => {
        let loads = 0;
        const cache = new DiagramCache(async () => { loads++; return 'model'; }, () => undefined, 1);
        try {
            cache.lookup('first', 1, 'one.md');
            await new Promise(resolve => setTimeout(resolve, 0));
            assert.strictEqual(cache.lookup('second', 1, 'two.md').state, 'error');
            assert.strictEqual(cache.lookup('first', 1, 'one.md').state, 'ready');
            assert.strictEqual(loads, 1);
            cache.forgetMarkdown('one.md');
            assert.strictEqual(cache.lookup('second', 1, 'two.md').state, 'loading');
            await new Promise(resolve => setTimeout(resolve, 0));
            assert.strictEqual(loads, 2);
        } finally { cache.dispose(); }
    });
    test('deduplicates models across fences and batches completion refreshes', async () => {
        let loads = 0;
        let refreshes = 0;
        const cache = new DiagramCache(async () => { loads++; return { name: 'same' }; }, () => refreshes++);
        try {
            cache.lookup('model', 1, 'one.md');
            cache.lookup('model', 1, 'two.md');
            cache.lookup('other', 1, 'one.md');
            await new Promise(resolve => setTimeout(resolve, 140));
            assert.strictEqual(loads, 2);
            assert.strictEqual(refreshes, 1);
            assert.strictEqual(cache.lookup('model', 1, 'one.md').state, 'ready');
            assert.strictEqual(cache.invalidate('unrelated'), false);
        } finally { cache.dispose(); }
    });

    test('ignores stale asynchronous results and results after disposal', async () => {
        const pending: ((value: string) => void)[] = [];
        const cache = new DiagramCache(() => new Promise<string>(resolve => pending.push(resolve)), () => undefined);
        cache.lookup('model', 1, 'one.md');
        await Promise.resolve();
        cache.lookup('model', 2, 'one.md');
        pending[0]('stale');
        await new Promise(resolve => setTimeout(resolve, 120));
        assert.strictEqual(cache.lookup('model', 2, 'one.md').state, 'loading');
        pending[1]('current');
        await new Promise(resolve => setTimeout(resolve, 0));
        assert.strictEqual(cache.lookup('model', 2, 'one.md').value, 'current');
        cache.dispose();
    });

    test('a model edit causes one completion refresh and identical results cause none', async () => {
        let value = 'original';
        let refreshes = 0;
        const cache = new DiagramCache(async () => value, () => refreshes++);
        try {
            cache.lookup('model', 1, 'one.md');
            await new Promise(resolve => setTimeout(resolve, 140));
            refreshes = 0;
            value = 'updated';
            cache.invalidate('model', 2);
            await new Promise(resolve => setTimeout(resolve, 240));
            assert.strictEqual(refreshes, 1);
            refreshes = 0;
            cache.invalidate('model', 3);
            await new Promise(resolve => setTimeout(resolve, 240));
            assert.strictEqual(refreshes, 0);
        } finally { cache.dispose(); }
    });

    test('renders loading, payload, and isolated errors through markdown-it', async function () {
        if (!(vscode as unknown as { _isMock?: boolean })._isMock) { this.skip(); }
        const workspace = vscode.workspace as unknown as { workspaceFolders: { uri: vscode.Uri }[]; textDocuments: vscode.TextDocument[] };
        const previousRoots = workspace.workspaceFolders;
        const previousDocuments = workspace.textDocuments;
        const originalJoin = vscode.Uri.joinPath;
        const cache = new DiagramCache<SysMLModelResult>(async () => ({ version: 1, elements: [element('System')] }), () => undefined);
        try {
            if ((vscode as unknown as { _isMock?: boolean })._isMock) {
                workspace.workspaceFolders = [{ uri: vscode.Uri.file('/work') }];
                workspace.textDocuments = [];
                vscode.Uri.joinPath = (base, ...segments) => Utils.joinPath(URI.from(base), ...segments);
            }
            const markdown = installMarkdownPlugin(new MarkdownIt(), cache);
            const text = '```sysmlv2-view\nmodel: model.sysml\n```\n\n```sysmlv2-view\nunknown: bad\n```\n\n```typescript\nconst test = 1;\n```';
            const environment = { currentDocument: vscode.Uri.file('/work/demo.md').toString() };
            assert.ok(markdown.render(text, environment).includes('sysml-md-loading'));
            await new Promise(resolve => setTimeout(resolve, 0));
            const html = markdown.render(text, environment);
            assert.ok(html.includes('data-graph="{&quot;'), 'the fence becomes a figure holding its diagram graph');
            assert.ok(html.includes('aria-label="model"'), 'labelled with the view shown');
            assert.ok(html.includes('sysml-md-error'));
            assert.ok(html.includes('language-typescript'));
            assert.ok(!html.includes('<script'));
        } finally {
            cache.dispose();
            workspace.workspaceFolders = previousRoots;
            workspace.textDocuments = previousDocuments;
            vscode.Uri.joinPath = originalJoin;
        }
    });
});

suite('Native Markdown preview integration', () => {
    test('renders a workspace model and inline errors through markdown.api.render', async function () {
        if ((vscode as unknown as { _isMock?: boolean })._isMock) { this.skip(); }
        this.timeout(45000);
        const folder = vscode.workspace.workspaceFolders?.[0];
        assert.ok(folder, 'Integration test requires the repository workspace.');
        const uri = vscode.Uri.joinPath(folder.uri, '.markdown-preview-integration.md');
        const content = '```sysmlv2-view\nmodel: Camera Example/camera-ibd.sysml\nview: CameraSystemAssembly\n```\n'
            + '\n```sysmlv2-view\nmodel: Camera Example/camera-ibd.sysml\nview: missing-view\n```\n';
        try {
            await vscode.workspace.fs.writeFile(uri, new globalThis.TextEncoder().encode(content));
            const document = await vscode.workspace.openTextDocument(uri);
            await vscode.extensions.getExtension('anwestm.sysml-v2-support')?.activate();
            await vscode.extensions.getExtension('vscode.markdown-language-features')?.activate();
            const html = await pollForResult(
                () => vscode.commands.executeCommand<string>('markdown.api.render', document),
                result => !!result?.includes('data-graph=') && result.includes('View not found'),
                35000,
            );
            assert.ok(html?.includes('CameraSystemAssembly'), 'Native Markdown renderer must contain the diagram graph.');
            assert.ok(html?.includes('sysml-md-error'), 'An invalid fence must not stop valid fences.');
        } finally { await vscode.workspace.fs.delete(uri); }
    });
});
