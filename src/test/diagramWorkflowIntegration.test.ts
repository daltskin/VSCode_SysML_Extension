/**
 * Phase 3 workflow in a real VS Code (skipped under the unit-test mock):
 * commands, a diagram panel per view, drill-down with Back/Forward, and the
 * "Create View" code action. Run with SYSML_TEST_FILES=diagramWorkflowIntegration.test.js.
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
});
