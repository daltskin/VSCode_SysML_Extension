/**
 * The "SysML Diagrams" tree in the Explorer: the views declared in the model
 * and the automatic views of its packages, parts, actions and states, as the
 * containment tree of CATIA Magic lists diagrams. Clicking a view opens it.
 */

import * as vscode from 'vscode';
import { viewCatalog, type CatalogNode } from '../views/viewCatalog';
import type { ViewKind } from '../views/viewSpec';
import type { DiagramHost } from './diagramHost';

const KIND_ICONS: Readonly<Record<ViewKind, string>> = {
    general: 'type-hierarchy',
    interconnection: 'circuit-board',
    actionFlow: 'debug-alt',
    stateTransition: 'symbol-event',
    sequence: 'list-ordered',
    other: 'symbol-misc',
};

export class DiagramTreeProvider implements vscode.TreeDataProvider<CatalogNode>, vscode.Disposable {
    private readonly changed = new vscode.EventEmitter<CatalogNode | undefined>();
    readonly onDidChangeTreeData = this.changed.event;
    private roots: Promise<CatalogNode[]> | undefined;
    private readonly parents = new Map<CatalogNode, CatalogNode>();

    constructor(private readonly host: DiagramHost) {}

    refresh(): void {
        this.roots = undefined;
        this.changed.fire(undefined);
    }

    getTreeItem(node: CatalogNode): vscode.TreeItem {
        const collapsible = node.children.length === 0 ? vscode.TreeItemCollapsibleState.None
            : node.kind === 'group' || (node.kind === 'package' && node.id.startsWith('views:'))
                ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed;
        const item = new vscode.TreeItem(node.label, collapsible);
        item.id = node.id;
        item.description = node.description;
        // sysmlView: a declared view; sysmlElement: an element with a standard view.
        item.contextValue = node.kind === 'view' ? 'sysmlView' : node.viewId ? 'sysmlElement' : node.kind;
        item.iconPath = new vscode.ThemeIcon(node.kind === 'group' ? 'folder-library'
            : node.kind === 'package' && !node.viewId ? 'package'
                : node.viewKind ? KIND_ICONS[node.viewKind] : 'symbol-class');
        if (node.viewId) {
            item.command = { command: 'sysml.diagrams.open', title: 'Open Diagram', arguments: [node.viewId] };
            item.tooltip = `${node.label}${node.description ? ` — ${node.description}` : ''}\nClick to open the diagram.`;
        }
        return item;
    }

    getParent(node: CatalogNode): CatalogNode | undefined {
        return this.parents.get(node);
    }

    /** The node that opens a view (the first, if several do). */
    async nodeFor(viewId: string): Promise<CatalogNode | undefined> {
        const find = (nodes: readonly CatalogNode[]): CatalogNode | undefined => {
            for (const node of nodes) {
                if (node.viewId === viewId) return node;
                const found = find(node.children);
                if (found) return found;
            }
            return undefined;
        };
        return find(await this.getChildren());
    }

    async getChildren(node?: CatalogNode): Promise<CatalogNode[]> {
        if (node) return [...node.children];
        this.roots ??= this.load();
        return this.roots;
    }

    dispose(): void {
        this.changed.dispose();
    }

    private async load(): Promise<CatalogNode[]> {
        try {
            const roots = viewCatalog(await this.host.model.load());
            this.parents.clear();
            const link = (node: CatalogNode): void => node.children.forEach(child => { this.parents.set(child, node); link(child); });
            roots.forEach(link);
            return roots;
        } catch (error) {
            this.host.log(`Diagram tree: ${error instanceof Error ? error.message : String(error)}`);
            // Loaded again on the next model change.
            this.roots = undefined;
            return [];
        }
    }
}
