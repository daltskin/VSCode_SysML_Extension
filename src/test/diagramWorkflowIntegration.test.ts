/**
 * Phase 3 workflow in a real VS Code (skipped under the unit-test mock):
 * commands, a diagram panel per view, drill-down with Back/Forward, and the
 * "Create View" code action, the live diagram that follows the cursor. Run with SYSML_TEST_FILES=diagramWorkflowIntegration.test.js.
 */

import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';
import { DiagramPanel } from '../diagram/host/diagramPanel';
import { openSample, pollForResult } from './helpers/integrationHelper';

const _isUnitTest = (vscode as any)._isMock === true;

suite('Document diagrams: workflow (integration)', () => {
    suiteSetup(async function () {
        if (_isUnitTest) return;
        this.timeout(60000);
        await openSample(path.join('Camera Example', 'camera-ibd.sysml'), 30000);
    });

    teardown(() => {
        if (!_isUnitTest) for (const panel of DiagramPanel.all()) panel.dispose();
    });

    test('commands are registered', async function () {
        if (_isUnitTest) return this.skip();
        const commands = await vscode.commands.getCommands(true);
        for (const command of ['sysml.diagrams.open', 'sysml.diagrams.createView', 'sysml.diagrams.back', 'sysml.diagrams.forward',
            'sysml.diagrams.refreshTree', 'sysml.diagrams.openToSide', 'sysml.diagrams.revealSource']) {
            assert.ok(commands.includes(command), command);
        }
    });

    test('a view opens in its own panel; drilling down navigates in place with Back/Forward', async function () {
        if (_isUnitTest) return this.skip();
        this.timeout(60000);
        const general = 'auto:general:CameraTestIBD';
        const assembly = 'auto:interconnection:CameraTestIBD::CameraSystemAssembly';
        await vscode.commands.executeCommand('sysml.diagrams.open', general);
        const panel = await pollForResult(async () => DiagramPanel.all().find(p => p.viewId === general && p.model), p => !!p, 45000);
        assert.ok(panel, 'the panel renders the view');

        panel.navigate(assembly);
        assert.strictEqual(panel.viewId, assembly);
        assert.deepStrictEqual(DiagramPanel.all().map(p => p.viewId), [assembly], 'one panel, now showing the drilled-down view');
        panel.goBack();
        assert.strictEqual(panel.viewId, general);
        panel.goForward();
        assert.strictEqual(panel.viewId, assembly);

        // Opening a view that is already shown reveals its panel.
        await vscode.commands.executeCommand('sysml.diagrams.open', assembly);
        assert.strictEqual(DiagramPanel.all().length, 1);
    });

    test('"Create View" is offered as a code action on a part definition', async function () {
        if (_isUnitTest) return this.skip();
        this.timeout(60000);
        const document = vscode.workspace.textDocuments.find(d => d.uri.fsPath.endsWith('camera-ibd.sysml'));
        assert.ok(document);
        const line = document.getText().split(/\r?\n/).findIndex(text => text.includes('part def CameraSystemAssembly'));
        const position = new vscode.Position(line, document.lineAt(line).text.indexOf('CameraSystemAssembly') + 2);
        const actions = await pollForResult(
            () => vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', document.uri, new vscode.Range(position, position)),
            result => !!result?.some(action => action.title.startsWith('Create InterconnectionView')),
            45000,
        );
        const action = actions?.find(a => a.title.startsWith('Create InterconnectionView'));
        assert.strictEqual(action?.title, "Create InterconnectionView of 'CameraSystemAssembly'");
        assert.strictEqual(action?.command?.command, 'sysml.diagrams.createView');
    });

    test('the live diagram opens beside the editor, follows the cursor and can be locked', async function () {
        if (_isUnitTest) return this.skip();
        this.timeout(90000);
        const document = vscode.workspace.textDocuments.find(d => d.uri.fsPath.endsWith('camera-ibd.sysml'));
        assert.ok(document);
        const editor = await vscode.window.showTextDocument(document, vscode.ViewColumn.One);
        // Earlier suites can leave the keyboard focus in a view (the model explorer, a panel):
        // put it in the editor, so the assertion below tests the live diagram, not them.
        await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
        await pollForResult(async () => vscode.window.activeTextEditor?.document, active => active === document, 5000);
        const lineOf = (text: string): number => document.getText().split(/\r?\n/).findIndex(line => line.includes(text));
        const moveTo = (line: number): void => {
            const position = new vscode.Position(line, document.lineAt(line).firstNonWhitespaceCharacterIndex + 1);
            editor.selection = new vscode.Selection(position, position);
        };

        moveTo(lineOf('part def CameraSystemAssembly'));
        await vscode.commands.executeCommand('sysml.diagrams.openLive');
        const live = await pollForResult(async () => DiagramPanel.livePanel?.model ? DiagramPanel.livePanel : undefined, p => !!p, 45000);
        assert.ok(live?.live);
        assert.strictEqual(live.viewId, 'auto:interconnection:CameraTestIBD::CameraSystemAssembly');
        assert.strictEqual(vscode.window.activeTextEditor?.document, document, 'the editor keeps the focus');

        // Into a part with parts of its own: its diagram. A part with none inside keeps the one around it.
        moveTo(lineOf('part camera : CameraSystem'));
        await pollForResult(async () => live.viewId, id => id === 'auto:interconnection:CameraTestIBD::CameraSystemAssembly::camera', 10000);
        moveTo(lineOf(':>> focalLengthMm'));
        await new Promise(resolve => setTimeout(resolve, 600));
        assert.strictEqual(live.viewId, 'auto:interconnection:CameraTestIBD::CameraSystemAssembly::camera');
        moveTo(0);
        await pollForResult(async () => live.viewId, id => id === 'auto:general:CameraTestIBD', 10000);

        // Opening it again reuses it; locking makes it an ordinary panel and the next live diagram a new one.
        await vscode.commands.executeCommand('sysml.diagrams.openLive');
        assert.strictEqual(DiagramPanel.livePanel, live);
        await vscode.commands.executeCommand('sysml.diagrams.lockLive');
        assert.strictEqual(DiagramPanel.livePanel, undefined);
        assert.ok(!live.live);
        moveTo(lineOf('part def CameraSystemAssembly'));
        await new Promise(resolve => setTimeout(resolve, 600));
        assert.strictEqual(live.viewId, 'auto:general:CameraTestIBD', 'a locked diagram no longer follows the cursor');
        await vscode.commands.executeCommand('sysml.diagrams.open', 'auto:general:CameraTestIBD');
        assert.strictEqual(DiagramPanel.all().length, 1, 'the locked diagram is the panel of its view');
    });
});
