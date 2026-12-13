import * as assert from 'assert';
import * as vscode from 'vscode';
import { enabledOriginal, ORIGINAL_EXTENSION_ID } from '../originalExtension';

suite('Original extension detection', () => {
    const context = (id: string) => ({ extension: { id } }) as unknown as vscode.ExtensionContext;

    test('finds the original when it is enabled next to this fork', () => {
        const get = vscode.extensions.getExtension;
        const original = { id: ORIGINAL_EXTENSION_ID, packageJSON: { version: '0.46.0' } };
        try {
            (vscode.extensions as { getExtension: unknown }).getExtension = (id: string) => (id === ORIGINAL_EXTENSION_ID ? original : undefined);
            assert.strictEqual(enabledOriginal(context('anwestm.sysml-v2-support')), original);
            assert.strictEqual(enabledOriginal(context('jamied.sysml-v2-support')), undefined, 'never itself');
            (vscode.extensions as { getExtension: unknown }).getExtension = () => undefined;
            assert.strictEqual(enabledOriginal(context('anwestm.sysml-v2-support')), undefined);
        } finally {
            (vscode.extensions as { getExtension: unknown }).getExtension = get;
        }
    });
});
