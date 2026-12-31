/**
 * Web (browser) integration tests.
 *
 * These run inside the REAL VS Code web extension host (the same worker
 * runtime vscode.dev uses), launched headlessly by `@vscode/test-web`.
 * Unlike the Node smoke test, this proves the extension activates and the
 * browser-hosted language server (a Web Worker) actually answers requests.
 */
import * as vscode from 'vscode';

const EXTENSION_ID = 'JamieD.sysml-v2-support';

/** Minimal browser-safe assertions (Node's `assert` is unavailable here). */
const assert = {
    ok(value: unknown, message?: string): asserts value {
        if (!value) {
            throw new Error(message ?? `Expected truthy value, got ${String(value)}`);
        }
    },
    strictEqual<T>(actual: T, expected: T, message?: string): void {
        if (actual !== expected) {
            throw new Error(message ?? `Expected ${String(expected)}, got ${String(actual)}`);
        }
    },
};

const SAMPLE = `package VehicleModel {
    part def Vehicle {
        part engine : Engine;
        attribute mass : Real;
    }
    part def Engine {
        attribute power : Real;
    }
}
`;

/** Poll until `fn` returns a truthy value or the timeout elapses. */
async function waitFor<T>(fn: () => Thenable<T> | T, timeoutMs = 25000, intervalMs = 250): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    let last: T;
    for (;;) {
        last = await fn();
        if (last) {
            return last;
        }
        if (Date.now() > deadline) {
            return last;
        }
        await new Promise((r) => setTimeout(r, intervalMs));
    }
}

suite('SysML Web Extension', () => {
    test('runs in the browser web extension host (no Node runtime)', () => {
        assert.strictEqual(vscode.env.uiKind, vscode.UIKind.Web, 'expected Web uiKind');
        assert.strictEqual(typeof (globalThis as { process?: unknown }).process, 'undefined',
            'expected no Node process global in the web host');
    });

    test('activates the extension', async () => {
        const ext = vscode.extensions.getExtension(EXTENSION_ID);
        if (!ext) { assert.fail(`extension ${EXTENSION_ID} not found`); }
        await ext.activate();
        assert.strictEqual(ext.isActive, true, 'extension failed to activate');
    });

    test('browser language server answers document symbol requests', async () => {
        const doc = await vscode.workspace.openTextDocument({ language: 'sysml', content: SAMPLE });
        await vscode.window.showTextDocument(doc);

        const symbols = await waitFor(() =>
            vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
                'vscode.executeDocumentSymbolProvider', doc.uri)
                .then((r) => (Array.isArray(r) && r.length > 0 ? r : undefined)));

        assert.ok(Array.isArray(symbols) && symbols.length > 0,
            'expected the browser LSP worker to return document symbols');
        const names = symbols.map((s) => s.name).join(', ');
        assert.ok(/VehicleModel|Vehicle|Engine/.test(names),
            `expected SysML symbols, got: ${names}`);
    });

    test('browser language server answers hover requests', async () => {
        const doc = await vscode.workspace.openTextDocument({ language: 'sysml', content: SAMPLE });
        await vscode.window.showTextDocument(doc);

        // Position over "Vehicle" in "part def Vehicle".
        const offset = SAMPLE.indexOf('part def Vehicle') + 'part def '.length + 2;
        const pos = doc.positionAt(offset);

        const hovers = await waitFor(() =>
            vscode.commands.executeCommand<vscode.Hover[]>(
                'vscode.executeHoverProvider', doc.uri, pos)
                .then((r) => (Array.isArray(r) && r.length > 0 ? r : undefined)));

        assert.ok(Array.isArray(hovers) && hovers.length > 0,
            'expected the browser LSP worker to return a hover');
    });

    test('published server exposes verification, binding and conjugated port usages in the browser', async () => {
        const doc = await vscode.workspace.openTextDocument({ language: 'sysml', content: `package Web053 {
            port def P { in item value; }
            part h { port reversed : ~P; }
            verification def V;
            verification v : V;
            part a; part b;
            binding bound bind a = b;
            allocation allocated allocate a to b;
        }` });
        await vscode.window.showTextDocument(doc);
        const flatten = (items: vscode.DocumentSymbol[]): vscode.DocumentSymbol[] =>
            items.flatMap(item => [item, ...flatten(item.children ?? [])]);
        const expected = ['reversed', 'V', 'v', 'bound', 'allocated'];
        const symbols = await waitFor(async () => {
            const result = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
                'vscode.executeDocumentSymbolProvider', doc.uri);
            return result && expected.every(name =>
                flatten(result).some(symbol => symbol.name === name)) ? result : undefined;
        });
        assert.ok(symbols, 'published-model declarations must reach the real browser worker');
    });

    test('published effective names and library navigation survive browser edits', async () => {
        const text = 'package NamingWeb054 { action def Test :> Actions::Action { '
            + 'perform action :>> start; } }';
        const document = await vscode.workspace.openTextDocument({ language: 'sysml', content: text });
        await vscode.window.showTextDocument(document);
        const flatten = (items: vscode.DocumentSymbol[]): vscode.DocumentSymbol[] =>
            items.flatMap(item => [item, ...flatten(item.children ?? [])]);
        const hasStart = async (): Promise<boolean> => {
            const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
                'vscode.executeDocumentSymbolProvider', document.uri);
            return !!symbols && flatten(symbols).some(symbol => symbol.name === 'start');
        };
        assert.ok(await waitFor(hasStart), 'effective start name must reach the browser outline');
        const definitions = await waitFor(async () => {
            const result = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(
                'vscode.executeDefinitionProvider', document.uri, document.positionAt(text.indexOf('start') + 1));
            return result?.length ? result : undefined;
        });
        assert.ok(definitions?.length, 'library redefinition must navigate');
        const target = definitions[0];
        const library = await vscode.workspace.openTextDocument('uri' in target ? target.uri : target.targetUri);
        assert.ok(library.getText().includes('start'), 'library target must open in the browser');
        const edit = new vscode.WorkspaceEdit();
        edit.insert(document.uri, document.positionAt(text.length), '\n// unrelated edit');
        assert.ok(await vscode.workspace.applyEdit(edit));
        assert.ok(await waitFor(hasStart), 'effective name must survive the edit');
        assert.ok(!vscode.languages.getDiagnostics(document.uri).some(diagnostic =>
            diagnostic.code === 'unresolved-redefinition'), 'valid library member must not be unresolved');
    });

    test('browser worker exposes assert/satisfy and nested time portions', async () => {
        const doc = await vscode.workspace.openTextDocument({ language: 'sysml', content: `package P {
            constraint def C;
            requirement def R { require constraint required : C; }
            part p {
                assert constraint checked : C;
                satisfy requirement met : R by p;
                timeslice phase { snapshot instant; }
            }
        }` });
        await vscode.window.showTextDocument(doc);
        const flatten = (items: vscode.DocumentSymbol[]): vscode.DocumentSymbol[] =>
            items.flatMap(item => [item, ...flatten(item.children ?? [])]);
        const symbols = await waitFor(async () => {
            const result = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
                'vscode.executeDocumentSymbolProvider', doc.uri);
            return result && flatten(result).some(symbol => symbol.name === 'instant') ? result : undefined;
        });
        assert.ok(symbols);
        const all = flatten(symbols);
        for (const name of ['required', 'checked', 'met', 'phase', 'instant']) {
            assert.ok(all.some(symbol => symbol.name === name), `Missing browser symbol ${name}`);
        }
        assert.ok(all.find(symbol => symbol.name === 'phase')
            ?.children.some(symbol => symbol.name === 'instant'), 'snapshot must belong to timeslice');
    });

    test('KerML association, edits and explicit mode overrides reach the browser worker', async () => {
        let doc = await vscode.workspace.openTextDocument(
            vscode.Uri.parse('untitled:/browser-routing.kerml'));
        assert.strictEqual(doc.languageId, 'kerml');
        await vscode.window.showTextDocument(doc);
        const replace = async (text: string): Promise<void> => {
            const edit = new vscode.WorkspaceEdit();
            edit.replace(doc.uri, new vscode.Range(doc.positionAt(0),
                doc.positionAt(doc.getText().length)), text);
            assert.ok(await vscode.workspace.applyEdit(edit));
        };
        const names = async (): Promise<string> => {
            const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
                'vscode.executeDocumentSymbolProvider', doc.uri);
            const flatten = (items: vscode.DocumentSymbol[]): string[] =>
                items.flatMap(item => [item.name, ...flatten(item.children ?? [])]);
            return flatten(symbols ?? []).join(', ');
        };
        await replace('package K { class BrowserClass; feature x[0..*] : BrowserClass; }');
        assert.ok(await waitFor(async () => (await names()).includes('BrowserClass')),
            'expected KerML class from browser worker');
        await replace('package K { class ChangedClass; }');
        assert.ok(await waitFor(async () => (await names()).includes('ChangedClass')),
            'expected edited KerML class');
        doc = await vscode.languages.setTextDocumentLanguage(doc, 'sysml');
        await replace('package P { part def ExplicitSysML; }');
        assert.ok(await waitFor(async () => (await names()).includes('ExplicitSysML')),
            'explicit SysML mode must override .kerml');
        doc = await vscode.languages.setTextDocumentLanguage(doc, 'kerml');
        await replace('package K { class BackToKerML; }');
        assert.ok(await waitFor(async () => (await names()).includes('BackToKerML')),
            'changing mode back must refresh the browser parser');
    });
});
