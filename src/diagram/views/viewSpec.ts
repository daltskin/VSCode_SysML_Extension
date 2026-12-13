/**
 * Which diagrams the model offers, and what each one exposes.
 *
 * A diagram is a view usage (SysML v2 7.26.5). Besides the view usages the
 * model declares, every package, part, action and state has an automatic view
 * of the standard kind Table 34 (9.2.20) assigns as its default compartment:
 * General View for a package, Interconnection View for a part, Action Flow
 * View for an action, State Transition View for a state.
 */

import type { ModelElement, ModelIndex } from '../model/modelIndex';
import { lastSegment } from '../model/modelIndex';

export type ViewKind = 'general' | 'interconnection' | 'actionFlow' | 'stateTransition' | 'other';

export interface ExposeSpec {
    /** As written, e.g. "Vehicle::*". */
    readonly text: string;
    /** `X` exposes X; `X::*` its members; `X::**` all members recursively (7.26.3). */
    readonly mode: 'element' | 'members' | 'recursive';
    readonly targetId?: string;
}

export interface ViewSpec {
    /** Element id of the view usage, or `auto:<kind>:<element id>`. */
    readonly id: string;
    readonly name: string;
    readonly kind: ViewKind;
    /** The view definition as written, e.g. "StandardViewDefinitions::GeneralView". */
    readonly viewDefinition?: string;
    readonly rendering?: 'tree' | 'nested';
    /** Namespace the view is declared in; names outside it are shown qualified. */
    readonly namespaceId?: string;
    readonly exposes: readonly ExposeSpec[];
    readonly filters: readonly string[];
    readonly elementId?: string;
    readonly automatic: boolean;
}

const STANDARD_VIEWS: Readonly<Record<string, ViewKind>> = {
    GeneralView: 'general', gv: 'general',
    InterconnectionView: 'interconnection', iv: 'interconnection',
    ActionFlowView: 'actionFlow', afv: 'actionFlow',
    StateTransitionView: 'stateTransition', stv: 'stateTransition',
};

export const VIEW_KIND_TITLES: Readonly<Record<ViewKind, string>> = {
    general: 'GeneralView', interconnection: 'InterconnectionView', actionFlow: 'ActionFlowView',
    stateTransition: 'StateTransitionView', other: 'View',
};

/** All view usages declared in the model, in model order. */
export function declaredViews(index: ModelIndex): ViewSpec[] {
    const views: ViewSpec[] = [];
    for (const element of index.all()) {
        if (element.kind === 'view') views.push(viewSpecOf(index, element));
    }
    return views;
}

/** The view spec of a view usage element. */
export function viewSpecOf(index: ModelIndex, element: ModelElement): ViewSpec {
    const chain = viewDefinitionChain(index, element);
    const kind = chain.kind;
    const exposes = [...element.view?.exposes ?? [], ...chain.exposes];
    const filters = [...element.view?.filters ?? [], ...chain.filters];
    const renderingText = element.view?.rendering ?? chain.rendering;
    return {
        id: element.id,
        name: element.name || element.displayName,
        kind,
        viewDefinition: element.types[0]?.text,
        rendering: renderingOf(renderingText),
        namespaceId: element.ownerId,
        exposes: exposes.map(text => exposeSpec(index, text, element.id)),
        filters,
        elementId: element.id,
        automatic: false,
    };
}

/** The automatic view Table 34 assigns to an element, if any. */
export function automaticView(index: ModelIndex, element: ModelElement): ViewSpec | undefined {
    const kind = defaultViewKind(element);
    if (!kind) return undefined;
    const exposeText = kind === 'general' ? `${element.id}::*` : element.id;
    return {
        id: `auto:${kind}:${element.id}`,
        name: element.name || element.displayName,
        kind,
        namespaceId: kind === 'general' ? element.id : element.ownerId,
        exposes: [{ text: exposeText, mode: kind === 'general' ? 'members' : 'element', targetId: element.id }],
        filters: [],
        automatic: true,
    };
}

/** Table 34: the default (standard view) compartment of an element. */
export function defaultViewKind(element: ModelElement): ViewKind | undefined {
    if (element.kind === 'package' || element.kind === 'library package') return 'general';
    if (element.kind === 'part def' || element.kind === 'part') return 'interconnection';
    if (/^(perform )?action( def)?$/.test(element.kind)) return 'actionFlow';
    if (/^(exhibit )?state( def)?$/.test(element.kind)) return 'stateTransition';
    return undefined;
}

export function parseViewId(index: ModelIndex, id: string): ViewSpec | undefined {
    const auto = /^auto:([A-Za-z]+):(.*)$/.exec(id);
    if (auto) {
        const element = index.get(auto[2]);
        const spec = element ? automaticView(index, element) : undefined;
        return spec && spec.kind === auto[1] ? spec : undefined;
    }
    const element = index.get(id);
    return element?.kind === 'view' ? viewSpecOf(index, element) : undefined;
}

function exposeSpec(index: ModelIndex, text: string, viewId: string): ExposeSpec {
    const mode = text.endsWith('::**') ? 'recursive' : text.endsWith('::*') ? 'members' : 'element';
    const base = mode === 'recursive' ? text.slice(0, -4) : mode === 'members' ? text.slice(0, -3) : text;
    const target = index.resolveName(base, viewId);
    return { text, mode, ...(target ? { targetId: target.id } : {}) };
}

function renderingOf(text: string | undefined): ViewSpec['rendering'] {
    if (!text) return undefined;
    const name = lastSegment(text);
    if (name === 'asTreeDiagram') return 'tree';
    if (name === 'asInterconnectionDiagram') return 'nested';
    return undefined;
}

/** Follow the view definition and its specializations to a standard view kind. */
function viewDefinitionChain(index: ModelIndex, view: ModelElement): {
    kind: ViewKind; exposes: string[]; filters: string[]; rendering?: string;
} {
    const exposes: string[] = [];
    const filters: string[] = [];
    let rendering: string | undefined;
    const seen = new Set<string>();
    let refs = view.types;
    while (refs.length) {
        const ref = refs[0];
        const standard = STANDARD_VIEWS[lastSegment(ref.text)];
        const definition = index.get(ref.id) ?? index.resolveName(ref.text, view.ownerId);
        if (definition && definition.kind === 'view def' && !seen.has(definition.id)) {
            seen.add(definition.id);
            exposes.push(...definition.view?.exposes ?? []);
            filters.push(...definition.view?.filters ?? []);
            rendering ??= definition.view?.rendering;
            refs = definition.specializes.length ? definition.specializes : definition.types;
            continue;
        }
        return { kind: standard ?? 'other', exposes, filters, rendering };
    }
    return { kind: 'general', exposes, filters, rendering };
}

/**
 * Whether an element passes the view's filter conditions. Supported forms:
 * `@SysML::<Metaclass>` (e.g. PartUsage, PartDefinition) and `@<Metadata>`;
 * other expressions are not evaluated and let every element pass.
 */
export function passesFilters(element: ModelElement, filters: readonly string[]): boolean {
    return filters.every(filter => {
        const match = /^@\s*([A-Za-z_][\w:]*)$/.exec(filter.trim());
        if (!match) return true;
        const name = lastSegment(match[1]);
        const metaclass = /^(\w+?)(Usage|Definition)$/.exec(name);
        if (metaclass && match[1].startsWith('SysML')) {
            const kind = metaclass[1].replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
            const isDefinition = metaclass[2] === 'Definition';
            if (element.isDefinition !== isDefinition) return false;
            const base = element.kind.replace(/ def$/, '').replace(/^(perform|exhibit) /, '');
            return base === kind;
        }
        return element.metadata.includes(name);
    });
}
