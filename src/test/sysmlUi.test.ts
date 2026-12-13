/**
 * The extension's user interface: the SysML side bar (Model, Diagrams,
 * Properties), the commands and menus of package.json, and the Properties
 * view's sheet, which shows an element as its node on a diagram does.
 */

import * as assert from 'assert';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { ModelIndex } from '../diagram/model/modelIndex';
import { propertiesBody } from '../diagram/host/propertiesHtml';
import { propertySheet, type PropertySheet } from '../diagram/views/properties';
import { lineText } from '../diagram/notation/text';

const ROOT = join(__dirname, '..', '..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const contributes = manifest.contributes;
const FIXTURE = join(ROOT, 'src', 'test', 'fixtures', 'navigation', 'call-behaviors.sysml.lsp.json');
const index = new ModelIndex(JSON.parse(readFileSync(FIXTURE, 'utf8')), [undefined]);

const section = (sheet: PropertySheet, title: string) => sheet.sections.find(s => s.title === title);
const rows = (sheet: PropertySheet, title: string) => section(sheet, title)?.rows.map(row => lineText(row.text)) ?? [];

suite('SysML side bar and commands (package.json)', () => {
    test('Model, Diagrams and Properties are the views of the SysML side bar', () => {
        assert.deepStrictEqual(contributes.viewsContainers.activitybar.map((c: { id: string }) => c.id), ['sysml']);
        assert.deepStrictEqual(contributes.views.sysml.map((v: { id: string }) => v.id),
            ['sysmlModelExplorer', 'sysmlDiagrams', 'sysmlProperties']);
        assert.strictEqual(contributes.views.sysml[2].type, 'webview');
        assert.strictEqual(contributes.views.explorer, undefined, 'nothing is left in the Explorer');
    });

    test('every menu entry names a contributed command or submenu', () => {
        const commands = new Set(contributes.commands.map((c: { command: string }) => c.command));
        const submenus = new Set(contributes.submenus.map((s: { id: string }) => s.id));
        for (const [menu, entries] of Object.entries(contributes.menus) as [string, { command?: string; submenu?: string }[]][]) {
            for (const entry of entries) {
                if (entry.command) assert.ok(commands.has(entry.command), `${menu}: ${entry.command}`);
                else assert.ok(submenus.has(entry.submenu), `${menu}: submenu ${entry.submenu}`);
            }
        }
        for (const keybinding of contributes.keybindings) assert.ok(commands.has(keybinding.command), keybinding.command);
    });

    test('the removed visualizer, game and inspectors leave no commands, settings or activation events', () => {
        const removed = ['sysml.showVisualizer', 'sysml.exportVisualization', 'sysml.visualizeFolder', 'sysml.visualizeFolderWithView',
            'sysml.changeVisualizerView', 'sysml.refreshVisualization', 'sysml.visualizePackage', 'sysml.showFeatureInspector', 'sysml.showSysRunner'];
        const text = JSON.stringify(manifest);
        for (const command of removed) assert.ok(!text.includes(`"${command}"`) && !text.includes(`onCommand:${command}`), command);
        for (const setting of ['sysml.visualization.defaultView', 'sysml.export.defaultScale', 'sysml.diagrams.renderer']) {
            assert.strictEqual(contributes.configuration.properties[setting], undefined, setting);
        }
        assert.ok(!text.includes("renderer != 'legacy'"), 'no when-clause depends on the old renderer');
    });

    test('command titles do not repeat the SysML category', () => {
        for (const command of contributes.commands) {
            assert.strictEqual(command.category, 'SysML', command.command);
            assert.ok(!/^SysML\b/.test(command.title), `${command.command}: ${command.title}`);
        }
    });

    test('Workbench, Architecture Explorer and Model Metrics are in the SysML Analysis submenu', () => {
        assert.deepStrictEqual(contributes.menus['sysml.analysis'].map((e: { command: string }) => e.command),
            ['sysml.showModelWorkbench', 'sysml.showArchitectureExplorer', 'sysml.showModelDashboard']);
        for (const menu of ['editor/context', 'explorer/context']) {
            assert.ok(contributes.menus[menu].some((e: { submenu?: string }) => e.submenu === 'sysml.analysis'), menu);
        }
    });

    test('a Model tree item opens its diagram from an inline button', () => {
        const inline = contributes.menus['view/item/context'].find((e: { command: string; group: string }) =>
            e.command === 'sysml.diagrams.openForElement' && e.group.startsWith('inline'));
        assert.ok(inline?.when.includes('view == sysmlModelExplorer'));
    });

    test('Report Issue goes to the fork', () => {
        const source = readFileSync(join(ROOT, 'src', 'telemetry', 'reportIssue.ts'), 'utf8');
        assert.ok(source.includes('https://github.com/anwestm/VSCode_SysML_Extension'));
        assert.ok(manifest.repository.url.includes('anwestm/VSCode_SysML_Extension'));
    });
});

suite('Getting-started walkthrough (package.json)', () => {
    const walkthrough = contributes.walkthroughs?.find((w: { id: string }) => w.id === 'sysml.gettingStarted');
    const steps: { id: string; description: string; media: { image?: string; markdown?: string }; completionEvents?: string[] }[] = walkthrough?.steps ?? [];

    test('follows the workflow: open, live diagram, browse, create view, layout, export, style', () => {
        assert.deepStrictEqual(steps.map(step => step.id), ['openModel', 'liveDiagram', 'browseDiagrams', 'createView', 'layout', 'export', 'style']);
    });

    test('every step has media that ships with the extension', () => {
        for (const step of steps) {
            const file = step.media.image ?? step.media.markdown;
            assert.ok(file, step.id);
            assert.ok(existsSync(join(ROOT, file)), `${step.id}: ${file}`);
            assert.ok(file.startsWith('media/'), `${step.id}: ${file} is outside media/, which .vscodeignore keeps`);
        }
    });

    test('command links and completion events name contributed commands, views and settings', () => {
        const commands = new Set(contributes.commands.map((c: { command: string }) => c.command));
        const views = new Set(Object.values(contributes.views).flat().map(v => (v as { id: string }).id));
        const settings = new Set(Object.keys(contributes.configuration.properties ?? Object.assign({}, ...contributes.configuration.map((c: { properties: object }) => c.properties))));
        for (const step of steps) {
            for (const [, command] of step.description.matchAll(/\(command:([\w.]+)/g)) {
                if (command.startsWith('workbench.')) continue;
                const view = command.endsWith('.focus') && command.slice(0, -'.focus'.length);
                assert.ok(commands.has(command) || (view && views.has(view)), `${step.id}: ${command}`);
            }
            for (const event of step.completionEvents ?? []) {
                const [kind, name] = event.split(':');
                if (kind === 'onCommand') assert.ok(commands.has(name), `${step.id}: ${event}`);
                if (kind === 'onView') assert.ok(views.has(name), `${step.id}: ${event}`);
                if (kind === 'onSettingChanged') assert.ok(settings.has(name), `${step.id}: ${event}`);
            }
        }
    });
});

suite('Properties view: an element as its node on a diagram', () => {
    test('a definition: name compartment, compartments of its features, and where it is used', () => {
        const sheet = propertySheet(index, index.require('CallTest::Brake'));
        assert.deepStrictEqual(sheet.header.map(lineText), ['«action def»', 'Brake']);
        assert.strictEqual(sheet.category, 'behavior');
        assert.strictEqual(sheet.corner, 'square', 'a definition has square corners (Table 4)');
        assert.deepStrictEqual(rows(sheet, 'general'), ['CallTest::Brake', 'CallTest']);
        assert.ok(rows(sheet, 'actions').includes('sense'));
        assert.deepStrictEqual(rows(sheet, 'used by'), ['brake : Brake in Drive', 'emergency : Brake in Drive', 'hold : Brake in Park']);
        assert.ok(sheet.diagramViewId, 'opens its own diagram');
    });

    test('a usage typed by a definition: rounded, typed by with a link, and the definition diagram', () => {
        const sheet = propertySheet(index, index.require('CallTest::Drive::brake'));
        assert.strictEqual(sheet.corner, 'rounded');
        const typed = section(sheet, 'relationships')?.rows.find(row => row.label === 'typed by');
        assert.ok(typed);
        assert.strictEqual(lineText(typed.text), ': Brake');
        assert.strictEqual(typed.targetId, 'CallTest::Brake');
        assert.ok(sheet.definitionViewId?.includes('CallTest::Brake'));
    });

    test('rows that name an element link to it; the owner links to the owner', () => {
        const sheet = propertySheet(index, index.require('CallTest::Drive'));
        const owner = section(sheet, 'general')?.rows.find(row => row.label === 'owner');
        assert.strictEqual(owner?.targetId, 'CallTest');
        const brake = section(sheet, 'actions')?.rows.find(row => lineText(row.text).startsWith('brake'));
        assert.strictEqual(brake?.targetId, 'CallTest::Drive::brake');
    });

    test('the HTML uses the node classes of the shared UI stylesheet and escapes model text', () => {
        const sheet = propertySheet(index, index.require('CallTest::Drive::brake'));
        const html = propertiesBody({ kind: 'sheet', sheet: { ...sheet, header: [...sheet.header,
            { role: 'detail', segments: [{ text: '<script>', kind: 'plain' }] }] } });
        assert.ok(html.includes('class="ui-node ui-category-behavior'));
        assert.ok(html.includes('ui-node--rounded'));
        assert.ok(html.includes('<div class="ui-compartment__title">relationships</div>'));
        assert.ok(html.includes('data-target="CallTest::Brake"'));
        assert.ok(html.includes('&lt;script&gt;') && !html.includes('<script>'));
        assert.ok(html.includes('data-open='), 'has an Open Diagram button');
        assert.strictEqual(propertiesBody({ kind: 'empty', message: 'Nothing <here>' }), '<div class="ui-empty">Nothing &lt;here&gt;</div>');
    });

    test('the shared stylesheet defines the diagram tokens for light and dark editor themes', () => {
        const css = readFileSync(join(ROOT, 'media', 'ui', 'sysml-ui.css'), 'utf8');
        for (const token of ['--ui-header-structure', '--ui-header-behavior', '--ui-node-line', '--ui-frame-tab-fill']) {
            assert.ok(css.includes(`${token}:`), token);
        }
        assert.ok(css.includes('body.sysml-ui.vscode-dark'));
        assert.ok(/\.t-kw\s*\{\s*font-weight:\s*700/.test(css), 'keywords bold, as in diagram rows');
    });
});
