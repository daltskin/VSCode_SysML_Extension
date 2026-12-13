/**
 * The diagrams of a model, as the "SysML Diagrams" tree shows them:
 *
 * - **Views**: the view usages declared in the model, under the package they
 *   are declared in.
 * - **Automatic views**: the standard view of each package, part, action and
 *   state (Table 34, 9.2.20), in the model's package structure.
 *
 * Kept free of VS Code so it can be tested in Node.
 */

import type { ModelElement, ModelIndex } from '../model/modelIndex';
import { automaticView, declaredViews, sequenceViewable, VIEW_KIND_TITLES, type ViewKind, type ViewSpec } from './viewSpec';

export interface CatalogNode {
    /** Stable within one catalog, for the tree's item ids. */
    readonly id: string;
    readonly label: string;
    readonly description?: string;
    readonly kind: 'group' | 'package' | 'view' | 'element';
    /** The view opened by clicking the node. */
    readonly viewId?: string;
    readonly viewKind?: ViewKind;
    /** Element to reveal in the source. */
    readonly elementId?: string;
    readonly children: readonly CatalogNode[];
}

/** Below this depth, elements are not listed (deep part trees are reached by drilling down). */
const MAX_ELEMENT_DEPTH = 3;

export function viewCatalog(index: ModelIndex): CatalogNode[] {
    const groups: CatalogNode[] = [];
    const declared = declaredGroup(index, declaredViews(index));
    if (declared.children.length) groups.push(declared);
    const automatic = index.roots.flatMap(root => automaticNode(index, root, 0, 'auto'));
    if (automatic.length) groups.push({ id: 'automatic', label: 'Automatic views', kind: 'group', children: automatic });
    return groups;
}

function declaredGroup(index: ModelIndex, views: readonly ViewSpec[]): CatalogNode {
    // Views by the package they are declared in, packages in model order.
    const byPackage = new Map<string, ViewSpec[]>();
    for (const view of views) {
        const owner = packageOf(index, index.get(view.elementId));
        const key = owner?.id ?? '';
        byPackage.set(key, [...byPackage.get(key) ?? [], view]);
    }
    const viewNode = (view: ViewSpec): CatalogNode => ({
        id: `view:${view.id}`,
        label: view.name,
        description: VIEW_KIND_TITLES[view.kind],
        kind: 'view',
        viewId: view.id,
        viewKind: view.kind,
        elementId: view.elementId,
        children: [],
    });
    const children: CatalogNode[] = [];
    for (const [packageId, packageViews] of byPackage) {
        const pkg = index.get(packageId);
        if (!pkg) {
            children.push(...packageViews.map(viewNode));
            continue;
        }
        children.push({
            id: `views:${pkg.id}`, label: pkg.id, kind: 'package', elementId: pkg.id, children: packageViews.map(viewNode),
        });
    }
    // A single package needs no folder of its own.
    const flat = children.length === 1 && children[0].kind === 'package' ? children[0].children : children;
    return { id: 'declared', label: 'Views', kind: 'group', children: flat };
}

/**
 * A package with its own General View and its members' views, or an element
 * with its standard view and those of its members.
 */
function automaticNode(index: ModelIndex, element: ModelElement, depth: number, prefix: string): CatalogNode[] {
    if (element.kind === 'view') return [];
    const isPackage = /package$/.test(element.kind);
    if (!isPackage && (!viewable(index, element) || depth > MAX_ELEMENT_DEPTH)) return [];
    const standard = automaticView(index, element);
    // An element whose only automatic view is a sequence view opens it; otherwise it is listed under the element.
    const sequenceView = standard ? undefined : automaticView(index, element, 'sequence');
    const view = standard ?? sequenceView;
    const sequence = standard ? automaticView(index, element, 'sequence') : undefined;
    const sequenceNode: CatalogNode[] = sequence ? [{
        id: `${prefix}:${element.id}#sequence`, label: element.name || element.displayName, description: VIEW_KIND_TITLES.sequence,
        kind: 'view', viewId: sequence.id, viewKind: 'sequence', elementId: element.id, children: [],
    }] : [];
    const children = [...sequenceNode, ...index.children(element.id)
        .filter(child => /package$/.test(child.kind) || viewable(index, child))
        .flatMap(child => automaticNode(index, child, isPackage ? depth : depth + 1, prefix))];
    if (!view && !children.length) return [];
    return [{
        id: `${prefix}:${element.id}`,
        label: element.name || element.displayName,
        description: view ? VIEW_KIND_TITLES[view.kind] : undefined,
        kind: isPackage ? 'package' : 'element',
        viewId: view?.id,
        viewKind: view?.kind,
        elementId: element.id,
        children,
    }];
}

/** Elements with a standard view of their own (Table 34): parts, actions and states; and owners of messages. */
function viewable(index: ModelIndex, element: ModelElement): boolean {
    return /^(part|action|state)( def)?$/.test(element.kind) || /^(perform action|exhibit state)$/.test(element.kind)
        || sequenceViewable(index, element);
}

function packageOf(index: ModelIndex, element: ModelElement | undefined): ModelElement | undefined {
    for (let owner = element && index.owner(element); owner; owner = index.owner(owner)) {
        if (/package$/.test(owner.kind)) return owner;
    }
    return undefined;
}
