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

export type ViewKind = 'general' | 'interconnection' | 'actionFlow' | 'stateTransition' | 'sequence' | 'other';

export interface ExposeSpec {
    /** As written, e.g. "Vehicle::*". */
    readonly text: string;
    /**
     * `X` exposes X; `X::*` its members; `X::*::**` its members recursively;
     * `X::**` X itself and its members recursively (a recursive membership
     * import, KerML 7.4.12; 7.26.3).
     */
    readonly mode: 'element' | 'members' | 'recursive' | 'subtree';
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
    /** A standard view not drawn yet (GridView, BrowserView, GeometryView), drawn as a General View instead. */
    readonly unsupportedView?: string;
    /** A declared view that exposes nothing, showing what it is declared in: its exposes are not written in the model. */
    readonly implicitExposes?: boolean;
}

const STANDARD_VIEWS: Readonly<Record<string, ViewKind>> = {
    GeneralView: 'general', gv: 'general',
    InterconnectionView: 'interconnection', iv: 'interconnection',
    ActionFlowView: 'actionFlow', afv: 'actionFlow',
    StateTransitionView: 'stateTransition', stv: 'stateTransition',
    SequenceView: 'sequence', sv: 'sequence',
};

/**
 * The standard views not drawn yet (9.2.20): drawn as a General View, a
 * BrowserView as its tree, and said so in the frame and the Diagrams view.
 */
const UNSUPPORTED_VIEWS: Readonly<Record<string, string>> = {
    GridView: 'GridView', grv: 'GridView',
    BrowserView: 'BrowserView', bv: 'BrowserView',
    GeometryView: 'GeometryView', gev: 'GeometryView',
};

export const VIEW_KIND_TITLES: Readonly<Record<ViewKind, string>> = {
    general: 'GeneralView', interconnection: 'InterconnectionView', actionFlow: 'ActionFlowView',
    stateTransition: 'StateTransitionView', sequence: 'SequenceView', other: 'View',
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
    const unsupported = chain.unsupported;
    const kind = unsupported ? 'general' : chain.kind;
    const exposes = [...element.view?.exposes ?? [], ...chain.exposes];
    const filters = [...element.view?.filters ?? [], ...chain.filters];
    const renderingText = element.view?.rendering ?? chain.rendering;
    // A view that exposes nothing shows what it is declared in (`part def P { view v : iv; }`), as that
    // element's automatic view of the view's kind does: an empty frame is never what was meant.
    const owner = exposes.length ? undefined : index.owner(element);
    const ownerKind = owner && kind !== 'other' && availableViewKinds(index, owner).includes(kind) ? kind
        : owner && kind === 'other' ? 'general' : undefined;
    return {
        id: element.id,
        name: element.name || element.displayName,
        kind,
        viewDefinition: element.types[0]?.text,
        // A BrowserView is the membership tree of what it shows (9.2.20): a General View drawn as a tree.
        rendering: renderingOf(renderingText) ?? (unsupported === 'BrowserView' ? 'tree' : undefined),
        ...(unsupported ? { unsupportedView: unsupported } : {}),
        namespaceId: owner && ownerKind ? automaticView(index, owner, ownerKind)?.namespaceId : namespaceOf(index, element),
        exposes: owner && ownerKind ? automaticExposes(index, owner, ownerKind)
            : exposes.map(text => exposeSpec(index, text, element.id)),
        ...(owner && ownerKind ? { implicitExposes: true } : {}),
        filters: filters.map(normalizeFilter),
        elementId: element.id,
        automatic: false,
    };
}

/**
 * The kind of automatic view the user chose for an element ("Show As"),
 * kept by the host; consulted when no kind is requested.
 */
export interface ViewKindChoices {
    get(elementId: string): ViewKind | undefined;
}

let viewKindChoices: ViewKindChoices = { get: () => undefined };

/** Set where the chosen kinds come from (the host's workspace state; tests). */
export function setViewKindChoices(choices: ViewKindChoices | undefined): void {
    viewKindChoices = choices ?? { get: () => undefined };
}

/** The kind the user chose for an element, if it can still be drawn. */
export function chosenViewKind(index: ModelIndex, element: ModelElement): ViewKind | undefined {
    const chosen = viewKindChoices.get(element.id);
    return chosen && availableViewKinds(index, element).includes(chosen) ? chosen : undefined;
}

/** Elements a view kind draws as its subject (exposed as `X`). */
const SUBJECTS: Partial<Record<ViewKind, RegExp>> = {
    interconnection: /^part( def)?$/,
    actionFlow: /^(perform )?action( def)?$/,
    stateTransition: /^(exhibit )?state( def)?$/,
};

/** Members a view kind draws, for an element that is not its subject: each exposed as `X::m`. */
const MEMBERS: Partial<Record<ViewKind, RegExp>> = {
    interconnection: /^part$/,
    actionFlow: /^(perform )?action$/,
    stateTransition: /^(exhibit )?state$/,
};

const KIND_ORDER: readonly ViewKind[] = ['general', 'interconnection', 'actionFlow', 'stateTransition', 'sequence'];

function drawnMembers(index: ModelIndex, element: ModelElement, kind: ViewKind): ModelElement[] {
    const pattern = MEMBERS[kind];
    if (!pattern) return [];
    // A state's entry, do and exit actions are part of the state, not a flow of their own.
    return index.children(element.id).filter(child => !child.isDefinition && !child.stateAction && !!child.name && pattern.test(child.kind));
}

/**
 * The kinds of automatic view an element can be shown as, its standard view
 * (Table 34) first: a General View of any package, definition or element
 * with members; an Interconnection, Action Flow or State Transition View of a
 * part, action or state, or of an element owning some; a Sequence View of an
 * element that owns messages.
 */
export function availableViewKinds(index: ModelIndex, element: ModelElement): ViewKind[] {
    if (element.kind === 'view' || element.kind === 'view def') return [];
    const standard = defaultViewKind(element);
    const kinds = KIND_ORDER.filter(kind => {
        if (kind === standard) return true;
        if (kind === 'general') return /package$/.test(element.kind) || element.isDefinition || index.children(element.id).length > 0;
        if (kind === 'sequence') return sequenceViewable(index, element);
        return SUBJECTS[kind]?.test(element.kind) || drawnMembers(index, element, kind).length > 0;
    });
    return standard ? [standard, ...kinds.filter(kind => kind !== standard)] : kinds;
}

/**
 * An element's automatic view: of the requested kind; else of the kind the
 * user chose for it; else the standard view Table 34 assigns, if any.
 * Undefined when the element cannot be shown as that kind.
 */
export function automaticView(index: ModelIndex, element: ModelElement, requested?: ViewKind): ViewSpec | undefined {
    const kinds = availableViewKinds(index, element);
    const kind = requested ?? [viewKindChoices.get(element.id), defaultViewKind(element)].find(k => !!k && kinds.includes(k));
    if (!kind || !kinds.includes(kind)) return undefined;
    return {
        id: `auto:${kind}:${element.id}`,
        name: element.name || element.displayName,
        kind,
        // Names are relative to the element when its members are drawn, else to its owner (the element is drawn itself).
        namespaceId: kind === 'sequence' || /package$/.test(element.kind) || (kind !== 'general' && !SUBJECTS[kind]?.test(element.kind))
            ? element.id : element.ownerId,
        exposes: automaticExposes(index, element, kind),
        filters: [],
        automatic: true,
    };
}

function automaticExposes(index: ModelIndex, element: ModelElement, kind: ViewKind): ExposeSpec[] {
    if (kind === 'general') {
        if (/package$/.test(element.kind)) return [{ text: `${element.id}::*`, mode: 'members', targetId: element.id }];
        return [
            { text: element.id, mode: 'element', targetId: element.id },
            { text: `${element.id}::*`, mode: 'members', targetId: element.id },
        ];
    }
    if (kind === 'sequence' || SUBJECTS[kind]?.test(element.kind)) return [{ text: element.id, mode: 'element', targetId: element.id }];
    return drawnMembers(index, element, kind).map(member => ({ text: member.id, mode: 'element', targetId: member.id }));
}

/** An element's standard view (Table 34), whatever kind was chosen for it: for output that must not depend on the workspace (Markdown). */
export function standardView(index: ModelIndex, element: ModelElement): ViewSpec | undefined {
    const kind = defaultViewKind(element);
    return kind ? automaticView(index, element, kind) : undefined;
}

/** The element an automatic view `auto:<kind>:<element id>` shows. */
export function automaticViewElementId(viewId: string): string | undefined {
    return /^auto:[A-Za-z]+:(.*)$/.exec(viewId)?.[1];
}

/**
 * Whether an element owns messages (`message m from a.e1 to b.e2;`), so it
 * has an automatic Sequence View: its occurrences as lifelines, the messages
 * between them (8.2.3.9). Table 34 assigns no element a sequence view by
 * default, so it is offered beside the element's standard view.
 */
export function sequenceViewable(index: ModelIndex, element: ModelElement): boolean {
    return index.connections.some(connection => connection.isMessage && connection.contextId === element.id);
}

/** The automatic views of an element: its standard view, and a sequence view if it owns messages. */
export function automaticViews(index: ModelIndex, element: ModelElement): ViewSpec[] {
    const views = [automaticView(index, element)];
    if (defaultViewKind(element) !== 'sequence') views.push(automaticView(index, element, 'sequence'));
    return views.filter((view): view is ViewSpec => !!view);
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
        const spec = element ? automaticView(index, element, auto[1] as ViewKind) : undefined;
        return spec && spec.kind === auto[1] ? spec : undefined;
    }
    const element = index.get(id);
    return element?.kind === 'view' ? viewSpecOf(index, element) : undefined;
}

function exposeSpec(index: ModelIndex, text: string, viewId: string): ExposeSpec {
    const [mode, base]: [ExposeSpec['mode'], string] = text.endsWith('::*::**') ? ['recursive', text.slice(0, -7)]
        : text.endsWith('::**') ? ['subtree', text.slice(0, -4)]
            : text.endsWith('::*') ? ['members', text.slice(0, -3)]
                : ['element', text];
    const target = index.resolveName(base, viewId);
    return { text, mode, ...(target ? { targetId: target.id } : {}) };
}

/** The namespace a view's names are relative to: its nearest owner that is not itself a view. */
function namespaceOf(index: ModelIndex, view: ModelElement): string | undefined {
    let owner = index.owner(view);
    while (owner && owner.kind === 'view') owner = index.owner(owner);
    return owner?.id;
}

/**
 * Filter expression with single spaces around its operators, whatever the
 * spacing it was written with (`@A::B  or@C::D` → `@A::B or @C::D`).
 */
export function normalizeFilter(text: string): string {
    return text.trim()
        .replace(/\s*(?:\b|(?<=[\w)]))(or|and|xor)\s*(?=@|not\b|\()/g, ' $1 ')
        .replace(/(^|[\s(])not\s*(?=@|\()/g, '$1not ')
        .replace(/\s+/g, ' ')
        .trim();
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
    kind: ViewKind; exposes: string[]; filters: string[]; rendering?: string; unsupported?: string;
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
        const unsupported = UNSUPPORTED_VIEWS[lastSegment(ref.text)];
        return { kind: standard ?? 'other', exposes, filters, rendering, ...(unsupported ? { unsupported } : {}) };
    }
    return { kind: 'general', exposes, filters, rendering };
}

/**
 * Whether an element passes the view's filter conditions (7.26.3). Supported
 * terms: `@SysML::<Metaclass>` (e.g. PartUsage, PartDefinition) and
 * `@<Metadata>`, combined with `or`, `and`, `not` and parentheses. A filter
 * that cannot be evaluated lets every element pass.
 */
export function passesFilters(element: ModelElement, filters: readonly string[]): boolean {
    return filters.every(filter => evaluateFilter(element, normalizeFilter(filter)) ?? true);
}

function evaluateFilter(element: ModelElement, text: string): boolean | undefined {
    const tokens = text.match(/\(|\)|@\s*[A-Za-z_][\w:]*|\bor\b|\band\b|\bxor\b|\bnot\b|\S+/g) ?? [];
    let position = 0;
    let failed = false;
    const peek = (): string | undefined => tokens[position];
    const term = (): boolean => {
        const token = tokens[position++];
        if (token === 'not') return !term();
        if (token === '(') {
            const value = disjunction();
            if (tokens[position++] !== ')') failed = true;
            return value;
        }
        if (token?.startsWith('@')) return matchesClassifier(element, token.slice(1).trim());
        failed = true;
        return true;
    };
    const conjunction = (): boolean => {
        let value = term();
        while (peek() === 'and') {
            position++;
            const right = term();
            value = value && right;
        }
        return value;
    };
    const disjunction = (): boolean => {
        let value = conjunction();
        while (peek() === 'or' || peek() === 'xor') {
            const operator = tokens[position++];
            const right = conjunction();
            value = operator === 'or' ? value || right : value !== right;
        }
        return value;
    };
    const value = disjunction();
    return failed || position !== tokens.length ? undefined : value;
}

function matchesClassifier(element: ModelElement, qualifiedName: string): boolean {
    const name = lastSegment(qualifiedName);
    const metaclass = /^(\w+?)(Usage|Definition)$/.exec(name);
    if (metaclass && qualifiedName.startsWith('SysML')) {
        const kind = metaclass[1].replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
        const isDefinition = metaclass[2] === 'Definition';
        if (element.isDefinition !== isDefinition) return false;
        const base = element.kind.replace(/ def$/, '').replace(/^(perform|exhibit) /, '');
        return base === kind;
    }
    return element.metadata.includes(name);
}
