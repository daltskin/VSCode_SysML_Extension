/**
 * The diagrams of a model, as the "SysML Diagrams" tree shows them:
 *
 * - **Views**: the view usages declared in the model, under the package they
 *   are declared in.
 * - **Automatic views**: the own diagram of each package, part, action and
 *   state that has one (`hasOwnDiagram`, Table 34, 9.2.20), of the kind
 *   chosen for it if any, in the model's package structure.
 *
 * Kept free of VS Code so it can be tested in Node.
 */

import type { ModelElement, ModelIndex } from '../model/modelIndex';
import { hasOwnDiagram, ownView } from './decomposition';
import { automaticView, chosenViewKind, declaredViews, defaultViewKind, sequenceViewable, VIEW_KIND_TITLES, type ViewKind, type ViewSpec } from './viewSpec';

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
        description: view.unsupportedView ? `${view.unsupportedView} (as GeneralView)` : VIEW_KIND_TITLES[view.kind],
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
 * with its own diagram (`hasOwnDiagram`, as the live diagram shows it) and
 * those of its members. An element shown as a kind the user chose is listed
 * with that kind; its sequence view, if it owns messages, under it.
 */
function automaticNode(index: ModelIndex, element: ModelElement, depth: number, prefix: string): CatalogNode[] {
    if (element.kind === 'view') return [];
    const isPackage = /package$/.test(element.kind);
    if (!isPackage && depth > MAX_ELEMENT_DEPTH) return [];
    const view = hasOwnDiagram(index, element) ? ownView(index, element) : undefined;
    const sequence = view && view.kind !== 'sequence' ? automaticView(index, element, 'sequence') : undefined;
    const sequenceNode: CatalogNode[] = sequence ? [{
        id: `${prefix}:${element.id}#sequence`, label: element.name || element.displayName, description: VIEW_KIND_TITLES.sequence,
        kind: 'view', viewId: sequence.id, viewKind: 'sequence', elementId: element.id, children: [],
    }] : [];
    const children = [...sequenceNode, ...index.children(element.id)
        .filter(child => /package$/.test(child.kind) || mayHaveDiagram(index, child))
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

/** Elements that may have a diagram of their own or own elements that do: parts, actions, states; owners of messages; a kind chosen. */
function mayHaveDiagram(index: ModelIndex, element: ModelElement): boolean {
    return !!defaultViewKind(element) || sequenceViewable(index, element) || !!chosenViewKind(index, element);
}

function packageOf(index: ModelIndex, element: ModelElement | undefined): ModelElement | undefined {
    for (let owner = element && index.owner(element); owner; owner = index.owner(owner)) {
        if (/package$/.test(owner.kind)) return owner;
    }
    return undefined;
}
