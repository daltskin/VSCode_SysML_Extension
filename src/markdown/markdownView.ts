/**
 * Which diagram a `sysmlv2-view` fence shows, drawn with the document-style
 * pipeline (src/diagram): the same notation and stylesheets as the diagram
 * tabs.
 *
 * `view` is, in order of precedence:
 * - the name of a view usage in the model (qualified, `Pkg::overview`, when
 *   two share a name);
 * - the name of an element with a standard view (a package, part, action or
 *   state), which shows that view (Table 34);
 * - a standard view definition: `GeneralView` shows the whole file;
 *   `InterconnectionView`, `ActionFlowView` and `StateTransitionView` the
 *   first part, action or state that has something inside it.
 * Without `view`, the General View of the whole file.
 */

import { ModelIndex, type ModelElement } from '../diagram/model/modelIndex';
import { buildDiagramGraph } from '../diagram/pipeline';
import type { QualifiedNames } from '../diagram/notation/shortNames';
import { hasOwnDecomposition } from '../diagram/views/decomposition';
import type { DiagramGraph, LayoutDirection, LayoutSpacing } from '../diagram/views/graph';
import { declaredViews, defaultViewKind, standardView, type ViewKind, type ViewSpec } from '../diagram/views/viewSpec';
import type { SysMLModelResult } from '../providers/sysmlModelTypes';

const KINDS: Readonly<Record<string, ViewKind>> = {
    GeneralView: 'general', InterconnectionView: 'interconnection',
    ActionFlowView: 'actionFlow', StateTransitionView: 'stateTransition',
};

/** Standard views the document-style pipeline does not draw yet. */
const NOT_YET = ['SequenceView', 'CaseView', 'GridView', 'BrowserView', 'GeometryView'];

/** The view a fence names, in a model of one file. */
export function markdownView(index: ModelIndex, view: string | undefined, fileName = 'model'): ViewSpec {
    const name = view?.replace(/^StandardViewDefinitions::/, '').trim();
    if (!name || name === 'GeneralView') return wholeFile(index, fileName);
    const declared = declaredViews(index);
    const usage = declared.find(spec => spec.id === name) ?? unique(declared.filter(spec => spec.name === name), name, 'view usages');
    if (usage) return usage;
    const element = index.get(name) ?? unique([...index.all()].filter(e => e.name === name && defaultViewKind(e)), name, 'elements');
    const own = element && standardView(index, element);
    if (own) return own;
    const kind = KINDS[name];
    if (kind) {
        const candidates = [...index.all()].filter(e => defaultViewKind(e) === kind);
        const first = candidates.find(e => hasOwnDecomposition(index, e)) ?? candidates[0];
        const spec = first && standardView(index, first);
        if (spec) return spec;
        throw new Error(`The model has nothing to show in a ${name}.`);
    }
    if (NOT_YET.includes(name)) throw new Error(`${name} is not supported yet: use GeneralView, InterconnectionView, ActionFlowView, StateTransitionView, or a view in the model.`);
    throw new Error(`View not found: ${name}`);
}

/** The diagram graph for a fence, ready for the preview script to lay out and draw. */
export interface MarkdownGraphOptions {
    readonly qualifiedNames?: QualifiedNames;
    readonly direction?: LayoutDirection;
    readonly spacing?: LayoutSpacing;
    /** Rows per compartment before an ellipsis row; 0: all. */
    readonly maxRows?: number;
    readonly wrap?: boolean;
    readonly pack?: boolean;
    readonly aspectRatio?: number;
}

export function markdownGraph(
    model: SysMLModelResult, uri: string, view: string | undefined, options: MarkdownGraphOptions = {},
): { graph: DiagramGraph; title: string } {
    const index = new ModelIndex(model, [uri]);
    const fileName = decodeURIComponent(uri.split('/').pop() ?? 'model');
    const spec = markdownView(index, view, fileName);
    return { graph: buildDiagramGraph(index, spec, {
        showInherited: true, maxRows: options.maxRows ?? 0, qualifiedNames: options.qualifiedNames, direction: options.direction, spacing: options.spacing,
        wrap: options.wrap, pack: options.pack, aspectRatio: options.aspectRatio,
    }), title: spec.name };
}

function unique<T>(matches: readonly T[], name: string, what: string): T | undefined {
    if (matches.length > 1) throw new Error(`${matches.length} ${what} are named ${name}: qualify the name, e.g. Package::${name}.`);
    return matches[0];
}

/** A General View of everything in the file: its package's, or of all its top-level elements. */
function wholeFile(index: ModelIndex, fileName: string): ViewSpec {
    const roots = index.roots;
    if (roots.length === 1 && roots[0].kind.endsWith('package')) {
        const own = standardView(index, roots[0]);
        if (own) return own;
    }
    return {
        id: 'markdown:general',
        name: fileName.replace(/\.(sysml|kerml)$/i, ''),
        kind: 'general',
        exposes: roots.map((root: ModelElement) => root.kind.endsWith('package')
            ? { text: `${root.id}::*`, mode: 'members' as const, targetId: root.id }
            : { text: root.id, mode: 'element' as const, targetId: root.id }),
        filters: [],
        automatic: false,
    };
}
