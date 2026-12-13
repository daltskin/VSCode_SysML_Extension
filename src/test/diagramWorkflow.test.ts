/**
 * The workflow around document-style diagrams (phase 3): the diagram tree,
 * following the editor, creating views, Back/Forward, error marking and the
 * view frame's metadata block. Model-level logic only; the VS Code wiring is
 * exercised manually (F5) and in the browser preview.
 */

import * as assert from 'assert';
import { ModelIndex } from '../diagram/model/modelIndex';
import { metadataLabel } from '../diagram/model/metadataValues';
import { buildDiagramGraph } from '../diagram/pipeline';
import { NavigationHistory, newViewEdit, viewKindsFor } from '../diagram/views/viewAuthoring';
import { viewCatalog, type CatalogNode } from '../diagram/views/viewCatalog';
import { parseViewId } from '../diagram/views/viewSpec';
import type { GraphNode } from '../diagram/views/graph';
import type { RangeDTO, SysMLElementDTO, SysMLModelResult } from '../providers/sysmlModelTypes';

const range = (startLine: number, startCharacter: number, endLine: number, endCharacter: number): RangeDTO =>
    ({ start: { line: startLine, character: startCharacter }, end: { line: endLine, character: endCharacter } });

function element(type: string, name: string, at: RangeDTO, extra: Partial<SysMLElementDTO> = {}): SysMLElementDTO {
    return { type, name, symbolId: `sym-${name}`, range: at, children: [], relationships: [], attributes: {}, ...extra };
}

/*
 * 0  package Plant {
 * 1      part def Pump {
 * 2          part motor;
 * 3      }
 * 4      action def Run;
 * 5      view overview : GeneralView {
 * 6          expose Plant::*;
 * 7      }
 * 8  }
 */
const SOURCE = [
    'package Plant {',
    '    part def Pump {',
    '        part motor;',
    '    }',
    '    action def Run;',
    '    view overview : GeneralView {',
    '        expose Plant::*;',
    '    }',
    '}',
].join('\n');

const URI = 'file:///plant.sysml';

function plant(diagnostics: SysMLModelResult['diagnostics'] = []): ModelIndex {
    return new ModelIndex({
        version: 1,
        elements: [element('package', 'Plant', range(0, 0, 8, 1), {
            children: [
                element('part def', 'Pump', range(1, 4, 3, 5), { children: [element('part', 'motor', range(2, 8, 2, 19))] }),
                element('action def', 'Run', range(4, 4, 4, 19)),
                element('view', 'overview', range(5, 4, 7, 5), {
                    attributes: { exposeTargets: 'Plant::*' },
                    relationships: [{ type: 'typing', source: 'overview', target: 'GeneralView' }],
                }),
            ],
        })],
        diagnostics,
    }, [URI]);
}

const labels = (nodes: readonly CatalogNode[]): unknown[] =>
    nodes.map(node => node.children.length ? [node.label, labels(node.children)] : node.label);

suite('Diagram workflow: diagram tree', () => {
    test('declared views, then the automatic views in package structure (Table 34)', () => {
        const catalog = viewCatalog(plant());
        assert.deepStrictEqual(labels(catalog), [
            ['Views', ['overview']],
            ['Automatic views', [['Plant', [['Pump', ['motor']], 'Run']]]],
        ]);
        const [views, automatic] = catalog;
        assert.strictEqual(views.children[0].viewId, 'Plant::overview');
        assert.strictEqual(views.children[0].description, 'GeneralView');
        const pkg = automatic.children[0];
        assert.strictEqual(pkg.viewId, 'auto:general:Plant');
        assert.strictEqual(pkg.children[0].viewId, 'auto:interconnection:Plant::Pump');
        assert.strictEqual(pkg.children[1].viewId, 'auto:actionFlow:Plant::Run');
        const index = plant();
        for (const node of [views.children[0], pkg, ...pkg.children]) {
            assert.ok(node.viewId && parseViewId(index, node.viewId), `${node.viewId} opens`);
        }
    });

    test('views in several packages are grouped by package', () => {
        const index = new ModelIndex({
            version: 1,
            elements: [
                element('package', 'A', range(0, 0, 2, 1), { children: [element('view', 'va', range(1, 4, 1, 20), { attributes: { exposeTargets: 'A::*' } })] }),
                element('package', 'B', range(3, 0, 5, 1), { children: [element('view', 'vb', range(4, 4, 4, 20), { attributes: { exposeTargets: 'B::*' } })] }),
            ],
        });
        assert.deepStrictEqual(labels(viewCatalog(index))[0], ['Views', [['A', ['va']], ['B', ['vb']]]]);
    });
});

suite('Diagram workflow: following the editor', () => {
    test('the innermost element at a position', () => {
        const index = plant();
        assert.strictEqual(index.elementAt(URI, { line: 2, character: 12 })?.id, 'Plant::Pump::motor');
        assert.strictEqual(index.elementAt(URI, { line: 1, character: 10 })?.id, 'Plant::Pump');
        assert.strictEqual(index.elementAt(URI, { line: 8, character: 0 })?.id, 'Plant');
        assert.strictEqual(index.elementAt('file:///other.sysml', { line: 2, character: 12 }), undefined);
    });
});

suite('Diagram workflow: errors are marked in diagrams', () => {
    test('an element with an error gets sysml-has-error', () => {
        const index = plant([{ code: 'unresolved', message: 'Unknown type', severity: 'error', range: range(2, 13, 2, 18), elementName: 'motor' }]);
        assert.ok(index.hasError('Plant::Pump::motor'));
        assert.ok(!index.hasError('Plant::Pump'));
        const view = parseViewId(index, 'auto:interconnection:Plant::Pump');
        assert.ok(view);
        const all = (nodes: readonly GraphNode[]): GraphNode[] => nodes.flatMap(node => [node, ...all(node.children)]);
        const nodes = all(buildDiagramGraph(index, view).nodes);
        const motor = nodes.find(node => node.elementId === 'Plant::Pump::motor');
        assert.ok(motor?.classes.includes('sysml-has-error'));
        assert.ok(nodes.filter(node => node !== motor).every(node => !node.classes.includes('sysml-has-error')));
    });

    test('warnings are not marked', () => {
        const index = plant([{ code: 'style', message: 'Naming', severity: 'warning', range: range(2, 13, 2, 18), elementName: 'motor' }]);
        assert.ok(!index.hasError('Plant::Pump::motor'));
    });
});

suite('Diagram workflow: Create View', () => {
    const lines = SOURCE.split('\n');
    const lineText = (line: number): string => lines[line] ?? '';
    const apply = (edit: { line: number; character: number; text: string }): string => {
        const out = [...lines];
        out[edit.line] = out[edit.line].slice(0, edit.character) + edit.text + out[edit.line].slice(edit.character);
        return out.join('\n');
    };

    test('a part definition gets an Interconnection View after the package\'s last member', () => {
        const index = plant();
        const edit = newViewEdit(index, index.require('Plant::Pump'), { lineText });
        assert.ok(edit);
        assert.deepStrictEqual([edit.line, edit.character], [7, 5]);
        assert.strictEqual(apply(edit).split('\n').slice(7, 12).join('\n'), [
            '    }',
            '',
            "    view 'Pump Interconnection' : InterconnectionView {",
            '        expose Pump;',
            '    }',
        ].join('\n'));
    });

    test('a package gets a General View of its members; names and kinds can be chosen', () => {
        const index = plant();
        const pkg = newViewEdit(index, index.require('Plant'), { lineText });
        assert.ok(pkg?.text.includes("view 'Plant Overview' : GeneralView {"));
        assert.ok(pkg?.text.includes('expose Plant::*;'));
        const custom = newViewEdit(index, index.require('Plant::Pump::motor'), { lineText, kind: 'general', name: 'motorTree', eol: '\r\n', indentUnit: '\t' });
        assert.strictEqual(custom?.text, '\r\n\r\n    view motorTree : GeneralView {\r\n    \texpose Pump::motor;\r\n    }');
    });

    test('the standard view of the element is offered first', () => {
        const index = plant();
        assert.deepStrictEqual(viewKindsFor(index.require('Plant::Run')), ['actionFlow', 'general', 'interconnection', 'stateTransition', 'sequence']);
        assert.deepStrictEqual(viewKindsFor(index.require('Plant')), ['general', 'interconnection', 'actionFlow', 'stateTransition', 'sequence']);
    });
});

suite('Diagram workflow: Back/Forward', () => {
    test('works like a browser history', () => {
        const history = new NavigationHistory('a');
        assert.ok(!history.canGoBack && !history.canGoForward);
        history.navigate('b');
        history.navigate('c');
        assert.strictEqual(history.back(), 'b');
        assert.strictEqual(history.back(), 'a');
        assert.strictEqual(history.back(), undefined);
        assert.strictEqual(history.forward(), 'b');
        history.navigate('d');
        assert.ok(!history.canGoForward, 'navigating drops the forward entries');
        assert.strictEqual(history.current, 'd');
        assert.strictEqual(history.back(), 'b');
        history.navigate('b');
        assert.strictEqual(history.current, 'b', 'navigating to the current entry changes nothing');
        assert.strictEqual(history.back(), 'a');
    });
});

suite('Diagram workflow: metadata values (Table 25)', () => {
    const view = (metadata: NonNullable<SysMLElementDTO['metadata']>, annotations?: string): ModelIndex => new ModelIndex({
        version: 1,
        elements: [element('package', 'P', range(0, 0, 3, 1), {
            children: [element('view', 'v', range(1, 4, 2, 5), { metadata, ...(annotations ? { attributes: { metadataAnnotations: annotations } } : {}) })],
        })],
    }, [undefined]);

    test('values as shown: strings unquoted, enumeration literals by name, definitions by last segment', () => {
        const index = view([{
            definition: 'Lib::ProjectInfo',
            values: [
                { feature: 'projectName', value: '"Pump; {stage} 2"' },
                { feature: 'status', value: 'StatusKind::Draft' },
                { feature: 'author', value: "'not a string'" },
                { feature: 'revision', value: '3' },
                { feature: 'note', value: '"say \\"hi\\""' },
            ],
        }]);
        assert.deepStrictEqual(index.metadataValues('P::v'), [{
            definition: 'ProjectInfo',
            values: [
                { feature: 'projectName', value: 'Pump; {stage} 2' },
                { feature: 'status', value: 'Draft' },
                { feature: 'author', value: "'not a string'" },
                { feature: 'revision', value: '3' },
                { feature: 'note', value: 'say "hi"' },
            ],
        }]);
    });

    test('metadata usages in the body count for `@M` filters like prefix annotations', () => {
        const index = view([{ name: 's', definition: 'Safety', values: [] }], 'Reviewed');
        assert.deepStrictEqual([...index.require('P::v').metadata].sort(), ['Reviewed', 'Safety']);
    });

    test('an element without metadata usages has none', () => {
        assert.deepStrictEqual(view([]).metadataValues('P::v'), []);
        assert.deepStrictEqual(view([]).metadataValues('P::missing'), []);
    });

    test('labels as in the figure', () => {
        assert.deepStrictEqual(['projectName', 'modifiedAt', 'author', 'status', 'reviewedBy', 'safety_level'].map(metadataLabel),
            ['Project', 'Date', 'Author', 'Status', 'Reviewed by', 'Safety level']);
    });
});
