/**
 * Navigating a large model one level at a time, as with call behaviours in
 * SysML v1 tools: an action usage typed by an action definition
 * (`action brake : Brake;`, `perform action steer : Steer;`) "calls" the
 * definition, whose own diagram shows what happens inside. Likewise a part
 * typed by a part definition, a state by a state definition.
 *
 * - `hasDecomposition`: the element's standard view (Table 34) would show
 *   something inside it, so its node gets a decomposition mark and
 *   double-clicking it leads somewhere.
 * - `drillTargets`: the views a double-click can open, and which one it
 *   opens: the definition's when the usage adds nothing of its own, else the
 *   usage's.
 * - `usagesOf`: where a definition is used ("called").
 * - `breadcrumb`: the owners of a view's element, each with its own view.
 * - `hasOwnDiagram`: whether an element has a diagram worth showing on its
 *   own, for the live diagram and the Diagrams tree alike.
 * - `liveViewFor`: the view a live diagram shows for the element at the
 *   cursor.
 */

import type { ModelElement, ModelIndex } from '../model/modelIndex';
import { shortLabel } from '../notation/labels';
import { automaticView, automaticViewElementId, chosenViewKind, defaultViewKind, sequenceViewable, viewSpecOf, type ViewKind, type ViewSpec } from './viewSpec';

/** Whether a feature appears inside an element's standard view of this kind. */
function isContent(kind: ViewKind, feature: ModelElement): boolean {
    switch (kind) {
        case 'actionFlow':
            return !feature.isDefinition && !feature.stateAction && !!feature.name && /\baction$/.test(feature.kind);
        case 'stateTransition':
            return !feature.isDefinition && !!feature.name && /^(exhibit )?state$/.test(feature.kind);
        case 'interconnection':
            return !feature.isDefinition && !!feature.name && (feature.kind === 'part' || feature.kind === 'item');
        default:
            return false;
    }
}

/** The features shown inside an element's standard view, with whether each is inherited. */
function contents(index: ModelIndex, element: ModelElement): { element: ModelElement; inherited: boolean }[] {
    const kind = defaultViewKind(element);
    if (!kind || kind === 'general') return [];
    return index.features(element.id).filter(entry => isContent(kind, entry.element));
}

/** Whether the element's standard view shows something inside it. */
export function hasDecomposition(index: ModelIndex, element: ModelElement): boolean {
    return contents(index, element).length > 0;
}

/** The definition a usage is typed by, if it has a standard view of the same kind. */
export function definitionOf(index: ModelIndex, element: ModelElement): ModelElement | undefined {
    if (element.isDefinition) return undefined;
    const kind = defaultViewKind(element);
    for (const ref of element.types) {
        const type = index.get(ref.id);
        if (type?.isDefinition && defaultViewKind(type) === kind) return type;
    }
    return undefined;
}

/** Whether the element's standard view shows features of its own, not only ones inherited from its definition. */
export function hasOwnDecomposition(index: ModelIndex, element: ModelElement): boolean {
    return contents(index, element).some(entry => !entry.inherited);
}

/** Whether a feature is drawn inside an element's own diagram of this kind, as well as its parts: its ports. */
function isDrawnInside(kind: ViewKind, feature: ModelElement): boolean {
    return isContent(kind, feature) || (kind === 'interconnection' && feature.kind === 'port' && !!feature.name);
}

/**
 * Whether an element has a diagram of its own, worth showing on its own: a
 * package; an element whose kind of diagram the user chose; an element that
 * owns messages; or a part, action or state whose standard view draws
 * something inside it (a part's parts or ports, an action's subactions, a
 * state's substates). Inherited features count for an element directly in a
 * package (`part sportsCar : Vehicle;`), not for one inside another element,
 * where a usage typed by a definition is a call (`action brake : Brake;`),
 * drawn in the diagram around it. The live diagram and the Diagrams tree
 * both go by this.
 */
export function hasOwnDiagram(index: ModelIndex, element: ModelElement): boolean {
    if (element.kind === 'view') return false;
    if (/package$/.test(element.kind) || chosenViewKind(index, element) || sequenceViewable(index, element)) return true;
    const kind = defaultViewKind(element);
    if (!kind) return false;
    const owner = index.owner(element);
    const inPackage = !owner || /package$/.test(owner.kind);
    return index.features(element.id).some(entry => (inPackage || !entry.inherited) && isDrawnInside(kind, entry.element));
}

/** An element's own diagram: of the kind chosen or its standard kind, else its sequence view. */
export function ownView(index: ModelIndex, element: ModelElement): ViewSpec | undefined {
    return automaticView(index, element) ?? automaticView(index, element, 'sequence');
}

/**
 * The view a live diagram shows when the cursor is on this element: the
 * innermost view declaration around it, or the innermost element with a
 * diagram of its own (`hasOwnDiagram`). So a line such as `action sense;` or
 * `action brake : Brake;` (a call: everything inside is Brake's) keeps the
 * diagram of the action around it, with the line's element selected, and
 * the diagram changes only on entering another element with a diagram of
 * its own.
 */
export function liveViewFor(index: ModelIndex, element: ModelElement | undefined): ViewSpec | undefined {
    for (let current = element; current; current = index.owner(current)) {
        if (current.kind === 'view') return viewSpecOf(index, current);
        const view = hasOwnDiagram(index, current) ? ownView(index, current) : undefined;
        if (view) return view;
    }
    return undefined;
}

export interface DrillTargets {
    /** The element's own standard view. */
    readonly usage?: ViewSpec;
    /** Its definition's standard view (for a usage typed by a definition). */
    readonly definition?: ViewSpec;
    /** The one a double-click opens. */
    readonly preferred?: ViewSpec;
}

/**
 * The views a double-click on an element can open. The definition's when the
 * usage adds nothing of its own to what the definition shows (it only calls
 * the definition), so the diagram is drawn once and shared; else the usage's
 * view, which shows the definition's content with the usage's additions.
 */
export function drillTargets(index: ModelIndex, element: ModelElement): DrillTargets {
    const usage = automaticView(index, element);
    const def = definitionOf(index, element);
    const definition = def ? automaticView(index, def) : undefined;
    if (!definition || !def) return { usage, preferred: usage };
    const own = hasOwnDecomposition(index, element);
    return { usage, definition, preferred: own || !hasDecomposition(index, def) ? usage : definition };
}

/** Usages typed by a definition, in model order: where it is "called". */
export function usagesOf(index: ModelIndex, definition: ModelElement): ModelElement[] {
    return [...index.all()].filter(element => !element.isDefinition && element.types.some(ref => ref.id === definition.id));
}

export interface Crumb {
    readonly label: string;
    readonly elementId: string;
    /** The element's standard view, if it has one. */
    readonly viewId?: string;
}

/** The owners of a view's element, outermost first, ending with the element itself. */
export function breadcrumb(index: ModelIndex, view: ViewSpec): Crumb[] {
    const elementId = view.automatic ? automaticViewElementId(view.id) : view.elementId;
    const crumbs: Crumb[] = [];
    for (let element = index.get(elementId); element; element = index.owner(element)) {
        const own = automaticView(index, element);
        crumbs.unshift({ label: crumbLabel(element), elementId: element.id, ...(own ? { viewId: own.id } : {}) });
    }
    return crumbs;
}

function crumbLabel(element: ModelElement): string {
    const type = element.types[0]?.text;
    return type && !element.isDefinition ? `${shortLabel(element)} : ${type}` : shortLabel(element);
}
