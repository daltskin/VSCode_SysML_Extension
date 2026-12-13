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
import type { EdgeLabel, GraphCompartment, GraphNode, ViewFrame } from './graph';
import { slug } from './graph';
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
    // features first), as in the specification's figures (Table 4).
    return [...groups.entries()]
        .map(([production, group]) => {
            const entries = group.entries;
            const limit = options.maxRows > 0 ? options.maxRows : entries.length;
            return {
                id: `${nodeId}#${production}`,
                production,
                title: group.title,
                rows: entries.slice(0, limit).map(entry => featureRow(entry, { variantKeyword: !element.isVariation })),
                truncated: entries.length > limit,
            };
        });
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
        ...view.exposes.map(expose => line('frame-info', seg('expose', 'kw'), ` ${expose.text}`)),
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
    succession: undefined, transition: undefined, entryTransition: undefined, allocation: undefined,
};

/** `«connection»` over `name : Def` in the middle of a named or typed connection (Table 11). */
export function connectionLabels(element: ModelElement | undefined, connection: ModelConnection, production: Production): EdgeLabel[] {
    if (production === 'binding-connection') return [{ placement: 'center', lines: [line('edge-label', '=')] }];
    const named = element && (element.name || element.types.length);
    const lines: TextLine[] = [];
    if (production === 'flow') {
        if (connection.itemType) lines.push(line('edge-label', connection.itemType));
    } else if (named) {
        const keyword = production === 'interface-connection' ? 'interface' : CONNECTION_KINDS.has(element.kind) ? element.kind : 'connection';
        lines.push(line('edge-label', `«${keyword}»`));
        const label = connectionLabel(element);
        if (label) lines.push(label);
    }
    return lines.length ? [{ placement: 'center', lines }] : [];
}
