/**
 * Helpers shared by the view builders: exposure, node construction with
 * compartments, the view frame, and semantic CSS classes.
 */

import type { FeatureEntry, ModelConnection, ModelElement, ModelIndex } from '../model/modelIndex';
import { lastSegment, quoteIfNeeded } from '../model/modelIndex';
import { metadataLabel } from '../model/metadataValues';
import { compartmentOf, nodeProduction } from '../notation/classify';
import type { Production } from '../notation/catalogue';
import { connectionLabel, featureRow, nameCompartment, type LabelContext } from '../notation/labels';
import { line, seg, type TextLine } from '../notation/text';
import type { EdgeLabel, GraphCompartment, GraphNode, ViewFrame } from '../core/graph';
import { slug } from '../core/graph';
import { passesFilters, VIEW_KIND_TITLES, type ViewSpec } from './viewSpec';

export interface NodeOptions {
    /** Show inherited features with `^` (Table 4, "Subclassification"). */
    readonly showInherited: boolean;
    /** Maximum rows per compartment before an ellipsis row; 0 = no limit. */
    readonly maxRows: number;
}

export const DEFAULT_NODE_OPTIONS: NodeOptions = { showInherited: true, maxRows: 0 };

/** Kinds that are diagrams or relationships rather than nodes of a general view. */
const NOT_NODES = new Set(['view', 'import', 'alias', 'comment', 'doc', 'metadata', 'dependency', 'expose',
    'flow', 'succession flow', 'binding', 'succession', 'transition', 'allocation']);

/** Connection usages: drawn as edges between their ends (Table 11), as nodes only when exposed by name. */
export const CONNECTION_KINDS = new Set(['connection', 'interface', 'flow', 'succession flow', 'binding', 'allocation']);

/**
 * Elements a view exposes, in model order, honouring its filters (7.26.3).
 * Connection usages are included only when exposed directly (`expose c1;`);
 * otherwise they are drawn as edges. A package exposed with `P::**` is the
 * view's context and is not drawn itself.
 */
export function exposedElements(index: ModelIndex, view: ViewSpec): ModelElement[] {
    return collectExposed(index, view, (element, direct) => {
        if (NOT_NODES.has(element.kind)) return false;
        return !CONNECTION_KINDS.has(element.kind) || (direct && !!element.name);
    });
}

/** Connection usages a view exposes (and its filters pass), drawn as edges when both ends are shown. */
export function exposedConnections(index: ModelIndex, view: ViewSpec): Set<string> {
    return new Set(collectExposed(index, view, element => CONNECTION_KINDS.has(element.kind)).map(element => element.id));
}

function collectExposed(
    index: ModelIndex, view: ViewSpec, accept: (element: ModelElement, direct: boolean) => boolean,
): ModelElement[] {
    const result = new Map<string, ModelElement>();
    const add = (element: ModelElement, direct = false): void => {
        if (!accept(element, direct) || !passesFilters(element, view.filters)) return;
        result.set(element.id, element);
    };
    const descend = (element: ModelElement): void => {
        for (const child of index.children(element.id)) {
            add(child);
            descend(child);
        }
    };
    for (const expose of view.exposes) {
        const target = index.get(expose.targetId);
        if (!target) continue;
        if (expose.mode === 'element') add(target, true);
        else if (expose.mode === 'members') index.children(target.id).forEach(child => add(child));
        else {
            if (expose.mode === 'subtree' && target.kind !== 'package' && target.kind !== 'library package') add(target, true);
            descend(target);
        }
    }
    return [...result.values()];
}

/** Semantic classes of a node or port for CSS (`sysml-def`, `sysml-kind-part`, `sysml-meta-Safety`, …). */
export function semanticClasses(element: ModelElement): string[] {
    const classes = [
        element.isDefinition ? 'sysml-def' : element.kind === 'package' ? 'sysml-package' : 'sysml-usage',
        `sysml-kind-${slug(element.kind)}`,
    ];
    if (element.isReference) classes.push('sysml-ref');
    if (element.isAbstract) classes.push('sysml-abstract');
    if (element.isVariation) classes.push('sysml-variation');
    if (element.isVariant) classes.push('sysml-variant');
    for (const metadata of element.metadata) classes.push(`sysml-meta-${slug(metadata)}`);
    return classes;
}

/**
 * A definition or usage node with its name compartment and textual
 * compartments. Features in `omit` (drawn as nodes of their own) are left out
 * of the compartments.
 */
export function elementNode(
    index: ModelIndex, element: ModelElement, context: LabelContext, options: NodeOptions,
    omit: ReadonlySet<string> = new Set(), id = element.id, inherited = false,
): GraphNode {
    const production = nodeProduction(element);
    // An actor is a stick figure with its name below it, without keyword or compartments (8.2.3.21 actor).
    const figure = production === 'actor';
    return {
        id,
        production,
        elementId: element.id,
        header: nameCompartment(element, context, { inherited, ...(figure ? { keyword: false } : {}) }),
        compartments: element.kind === 'package' || figure ? [] : compartments(index, element, options, omit, id),
        children: [],
        ports: [],
        classes: semanticClasses(element),
    };
}

function compartments(
    index: ModelIndex, element: ModelElement, options: NodeOptions, omit: ReadonlySet<string>, nodeId: string,
): GraphCompartment[] {
    const groups = new Map<Production, { title: string; entries: FeatureEntry[] }>();
    for (const entry of index.features(element.id)) {
        if (entry.inherited && !options.showInherited) continue;
        if (omit.has(entry.element.id)) continue;
        if (!entry.element.name && entry.element.kind === 'connection') continue;
        const choice = compartmentOf(element, entry.element);
        const group = groups.get(choice.production) ?? { title: choice.title, entries: [] };
        group.entries.push(entry);
        groups.set(choice.production, group);
    }
    // Compartments in order of first appearance in the feature list (inherited
    // features first), as in the specification's figures (Table 4); then who
    // performs or exhibits the element (Table 15, Table 17).
    return [...[...groups.entries()]
        .map(([production, group]) => {
            const entries = group.entries;
            const limit = options.maxRows > 0 ? options.maxRows : entries.length;
            return {
                id: `${nodeId}#${production}`,
                production,
                title: group.title,
                rows: entries.slice(0, limit).map(entry => {
                    const connection = CONNECTION_KINDS.has(entry.element.kind) || entry.element.kind === 'message'
                        ? index.connectionOf(entry.element.id) : undefined;
                    return featureRow(entry, { variantKeyword: !element.isVariation, ...(connection && !connection.ends ? { connection } : {}) });
                }),
                truncated: entries.length > limit,
            };
        }), ...performers(index, element, omit, nodeId)];
}

/**
 * The performed-by compartment of an action (Table 15, `QualifiedName*`) and the
 * exhibited-by compartment of a state (Table 17, `item1 : ItemDef1`): the
 * owners of the perform action and exhibit state usages that reference it,
 * except those drawn as «perform» or «exhibit» edges.
 */
function performers(index: ModelIndex, element: ModelElement, omit: ReadonlySet<string>, nodeId: string): GraphCompartment[] {
    const kind = /\baction\b/.test(element.kind) && !element.kind.startsWith('perform') ? 'perform action'
        : /\bstate\b/.test(element.kind) && !element.kind.startsWith('exhibit') ? 'exhibit state' : undefined;
    if (!kind) return [];
    const rows: TextLine[] = [];
    for (const candidate of index.all()) {
        if (candidate.kind !== kind || omit.has(candidate.id)) continue;
        if (![...candidate.references, ...candidate.subsets, ...candidate.types].some(ref => ref.id === element.id)) continue;
        const owner = index.owner(candidate);
        if (!owner || owner.id === element.id) continue;
        rows.push(kind === 'perform action'
            ? line('row', seg(owner.id.split('::').slice(1).map(quoteIfNeeded).join('::') || owner.name, 'name'))
            : featureRow({ element: owner, inherited: false }));
    }
    if (!rows.length) return [];
    const production: Production = kind === 'perform action' ? 'performed-by-compartment' : 'exhibited-by-compartment';
    return [{ id: `${nodeId}#${production}`, production, title: kind === 'perform action' ? 'performed by' : 'exhibited by', rows, truncated: false }];
}

/**
 * The view frame (Table 25): name tab «view» name : ViewDef, the expose and
 * filter clauses top right, and a metadata block bottom right.
 */
export function viewFrame(index: ModelIndex, view: ViewSpec): ViewFrame {
    const tab: TextLine[] = view.automatic
        ? [line('frame-tab', `«${VIEW_KIND_TITLES[view.kind].replace(/View$/, ' view').toLowerCase()}» `, seg(view.name, 'name'))]
        : [line('frame-tab', '«view» ', seg(quoteIfNeeded(view.name), 'name'),
            ...(view.viewDefinition ? [' : ', seg(lastSegment(view.viewDefinition), 'type')] : []))];
    const infoTopRight: TextLine[] = view.automatic ? [] : [
        ...(view.unsupportedView ? [line('frame-info', seg(view.unsupportedView, 'kw'),
            ` is not drawn yet: shown as a General View${view.unsupportedView === 'BrowserView' ? ' tree' : ''}`)] : []),
        ...(view.implicitExposes ? [] : view.exposes).map(expose => line('frame-info', seg('expose', 'kw'), ` ${expose.text}`)),
        ...view.filters.map(filter => line('frame-info', seg('filter', 'kw'), ` ${filter}`)),
    ];
    const element = index.get(view.elementId);
    // Metadata with values is shown as its values, `Label: value` (Table 25, note
    // to "Nested View"); metadata without values by name.
    const valued = element ? index.metadataValues(element.id).filter(metadata => metadata.values.length) : [];
    const infoBottomRight: TextLine[] = [
        ...valued.flatMap(metadata => metadata.values.map(value =>
            line('frame-info', seg(`${metadataLabel(value.feature)}:`, 'kw'), ` ${value.value}`))),
        ...(element?.metadata ?? [])
            .filter(name => !valued.some(metadata => metadata.definition === lastSegment(name)))
            .map(name => line('frame-info', `«${name}»`)),
    ];
    return { viewId: view.id, production: 'framed-view', tab, infoTopRight, infoBottomRight };
}

/** Edge production of each kind of connection (Table 11, 12, 14). */
export const CONNECTION_PRODUCTIONS: Readonly<Record<ModelConnection['kind'], Production | undefined>> = {
    connection: 'connection-graphical', interface: 'interface-connection', flow: 'flow', binding: 'binding-connection',
    succession: undefined, transition: undefined, entryTransition: undefined, allocation: 'allocate-relationship',
};

/** The ends of a connection, interface or allocation definition (`end part e1 : P1;`), owned and inherited. */
export function definitionEnds(index: ModelIndex, definition: ModelElement): ModelElement[] {
    return index.features(definition.id).map(entry => entry.element).filter(element => element.isEnd);
}

/**
 * A binary connection definition with direction indication (Table 11, p. 65):
 * one whose ends are named as its source and target end. The specification
 * shows the arrow but no textual difference; the end names are what the
 * representative notation writes (`sourceEnd`, `targetEnd`).
 */
export function isDirectedDefinition(index: ModelIndex, definition: ModelElement | undefined): boolean {
    if (!definition) return false;
    const ends = definitionEnds(index, definition);
    return ends.length === 2 && /^source/i.test(ends[0].name) && /^target/i.test(ends[1].name);
}

/** The edge production of a connection: directed when its definition is (Table 11 "Connection (with direction indication)"). */
export function connectionProduction(index: ModelIndex, connection: ModelConnection): Production | undefined {
    const production = CONNECTION_PRODUCTIONS[connection.kind];
    if (production !== 'connection-graphical') return production;
    const element = index.get(connection.elementId);
    return element && index.definitionsOf(element).some(definition => isDirectedDefinition(index, definition))
        ? 'connection-graphical-directed' : production;
}

/** `«connection»` over `name : Def` in the middle of a named or typed connection (Table 11), multiplicities at its ends. */
export function connectionLabels(element: ModelElement | undefined, connection: ModelConnection, production: Production): EdgeLabel[] {
    const middle = middleLabels(element, connection, production);
    // `connect [1] a to [0..*] b`: each end's multiplicity at that end, as a connection definition's (8.2.3.13).
    const at = (placement: 'source' | 'target', multiplicity: string | undefined): EdgeLabel[] => {
        const text = multiplicity?.replace(/^\[|\]$/g, '').trim();
        return text ? [{ placement, lines: [line('edge-label', text)] }] : [];
    };
    return [...middle, ...at('source', connection.sourceMultiplicity), ...at('target', connection.targetMultiplicity)];
}

function middleLabels(element: ModelElement | undefined, connection: ModelConnection, production: Production): EdgeLabel[] {
    if (production === 'binding-connection') return [{ placement: 'center', lines: [line('edge-label', '=')] }];
    if (production === 'allocate-relationship') {
        const label = element?.name || element?.types.length ? connectionLabel(element) : undefined;
        return [{ placement: 'center', lines: [line('edge-label', '«allocate»'), ...(label ? [label] : [])] }];
    }
    const named = element && (element.name || element.types.length);
    const lines: TextLine[] = [];
    if (production === 'flow') {
        if (connection.itemType) lines.push(line('edge-label', connection.itemType));
    } else if (named) {
        const keyword = production === 'interface-connection' ? 'interface' : CONNECTION_KINDS.has(element.kind) ? element.kind : 'connection';
        // A connection with direction indication shows only its declaration (Table 11, p. 66).
        if (production !== 'connection-graphical-directed') lines.push(line('edge-label', `«${keyword}»`));
        const label = connectionLabel(element);
        if (label) lines.push(label);
    }
    return lines.length ? [{ placement: 'center', lines }] : [];
}
