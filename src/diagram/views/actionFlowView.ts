/**
 * Action Flow View (8.2.3.17, Table 15). Each exposed action or action
 * definition is drawn with its graphical "action flow" compartment: its
 * subactions and control nodes, its parameters on its boundary, and the
 * successions, flows and bindings between them.
 *
 * - Subactions show their parameters as pins on their boundary (`in` left,
 *   `out` right, Table 15 "Action with Parameters").
 * - `first start;`, `then done;` and `then terminate;` get the start,
 *   done and terminate symbols; fork/join are bars, decision/merge diamonds.
 * - Successions are dashed with an open arrow, a guard as `[guard]`; flows
 *   solid with a filled arrow; bindings carry `=` (Table 15 "Action with
 *   Graphical Compartment", "Actions with Control Nodes").
 * - Subactions performed by parts (`perform action0.action1;` in a part) are
 *   grouped in swimlanes headed `«performer» part0.part1` (Table 15 "Perform
 *   Actions Swimlanes").
 *
 * Node ids are feature paths (`Pkg::action1.action2`), so the parameters of
 * two subactions typed by one definition stay apart.
 */

import type { ModelConnection, ModelElement, ModelIndex } from '../model/modelIndex';
import type { Production } from '../notation/catalogue';
import { featureRow, type LabelContext } from '../notation/labels';
import { line, type TextLine } from '../notation/text';
import { connectionLabels, elementNode, exposedElements, semanticClasses, viewFrame, type NodeOptions } from './common';
import type { DiagramGraph, EdgeLabel, GraphEdge, GraphNode, GraphPort, PortSide } from './graph';
import { passesFilters, type ViewSpec } from './viewSpec';

/** Control node kinds as the language server names them, with their production. */
const CONTROL_NODES: Readonly<Record<string, Production>> = {
    fork: 'fork-node', join: 'join-node', decide: 'decision-node', merge: 'merge-node',
};

/** Feature kinds drawn as nodes in an action flow compartment. */
function isFlowNode(element: ModelElement): boolean {
    if (element.isDefinition || element.stateAction) return false;
    return element.kind in CONTROL_NODES || /\baction$/.test(element.kind);
}

export function buildActionFlowView(index: ModelIndex, view: ViewSpec, options: NodeOptions): DiagramGraph {
    const exposed = exposedElements(index, view).filter(element => /\baction( def)?$/.test(element.kind));
    const exposedIds = new Set(exposed.map(element => element.id));
    const roots = exposed.filter(element => {
        for (let owner = index.owner(element); owner; owner = index.owner(owner)) if (exposedIds.has(owner.id)) return false;
        return true;
    });
    const context: LabelContext = { index, viewNamespaceId: view.namespaceId, shown: exposedIds };
    const edges: GraphEdge[] = [];
    const nodes = roots.map(root => new ActionFlow(index, view, options, context, edges).build(root));
    return { frame: viewFrame(index, view), layout: 'actionFlow', nodes, edges };
}

class ActionFlow {
    private readonly ids = new Set<string>();
    private readonly ports = new Set<string>();
    private readonly drawn = new Set<string>();
    private readonly symbols: GraphNode[] = [];

    constructor(
        private readonly index: ModelIndex,
        private readonly view: ViewSpec,
        private readonly options: NodeOptions,
        private readonly context: LabelContext,
        private readonly edges: GraphEdge[],
    ) {}

    build(root: ModelElement): GraphNode {
        const id = root.id;
        const features = this.index.features(root.id)
            .filter(entry => passesFilters(entry.element, this.view.filters))
            .map(entry => entry.element);
        const children = features.filter(element => isFlowNode(element)
            && (element.name || element.kind in CONTROL_NODES || element.actionExpression !== undefined));
        const nodeContext: LabelContext = { ...this.context, shown: new Set([...this.context.shown ?? [], root.id]) };
        const childNodes = new Map<string, GraphNode>();
        const unnamed = new Map<string, ModelElement[]>();
        for (const child of children) {
            const childId = `${id}.${child.name || `#${child.symbolId ?? childNodes.size}`}`;
            // Numbered by keyword as the language server names them: `decide#1`, `send#1`, `accept#1`.
            const keyword = child.kind.replace(/^(send|accept) action$/, '$1');
            if (!child.name) unnamed.set(keyword, [...unnamed.get(keyword) ?? [], child]);
            // A subaction is named within the action, also one inherited from its definition (`brake : Brake`).
            const childContext: LabelContext = child.ownerId ? { ...nodeContext, shown: new Set([...nodeContext.shown ?? [], child.ownerId]) } : nodeContext;
            childNodes.set(child.id, this.childNode(child, childId, childContext));
        }
        const base = elementNode(this.index, root, this.context, this.options, new Set(), id);
        const ownPorts = this.parameters(root, id, true);

        const resolve = (path: string): string | undefined => this.end(id, root, path, unnamed, childNodes);
        const first = this.edges.length;
        for (const contextId of this.contextsOf(root)) {
            for (const connection of this.index.connections.filter(c => c.contextId === contextId)) {
                this.connect(connection, resolve);
            }
        }
        const own = this.edges.slice(first);

        // Swimlanes: subactions performed by parts, by performer.
        const performed = this.swimlanes(root, childNodes);
        if (!performed.size) {
            return {
                ...base,
                // Name compartment and graphical compartment only (Table 15 figures).
                compartments: [],
                children: [...this.symbols, ...childNodes.values()],
                ports: ownPorts,
            };
        }
        // Every node in a lane: a symbol or unperformed subaction joins the lane
        // of the first node it is connected to (else the first lane).
        const laneOf = new Map<string, string>();
        for (const [performerId, members] of performed) for (const member of members) laneOf.set(member.id, performerId);
        const pending = [...this.symbols, ...[...childNodes.values()].filter(node => !laneOf.has(node.id))];
        for (let pass = 0; pass < pending.length && pending.some(node => !laneOf.has(node.id)); pass++) {
            for (const node of pending) {
                if (laneOf.has(node.id)) continue;
                const neighbour = own.map(edge => edge.source === node.id ? edge.target : edge.target === node.id ? edge.source : undefined)
                    .map(other => other && laneOf.get(this.nodeOf(other)))
                    .find(lane => lane !== undefined);
                if (neighbour) laneOf.set(node.id, neighbour);
            }
        }
        const firstLane = [...performed.keys()][0];
        for (const node of pending) {
            if (!laneOf.has(node.id)) laneOf.set(node.id, firstLane);
            const lane = laneOf.get(node.id) as string;
            performed.set(lane, [...performed.get(lane) ?? [], node]);
        }
        const lanes = [...performed].map(([performerId, children]): GraphNode => {
            const performer = this.index.require(performerId);
            return {
                id: `${id}.#lane:${performerId}`,
                production: 'swimlane',
                elementId: performerId,
                header: [line('keyword', '«performer»'), line('name', this.performerPath(performer))],
                compartments: [],
                children,
                ports: [],
                classes: ['sysml-swimlane'],
            };
        });
        return { ...base, compartments: [], children: lanes, ports: ownPorts, lanes: true };
    }

    private childNode(element: ModelElement, id: string, context: LabelContext): GraphNode {
        this.ids.add(id);
        const control = CONTROL_NODES[element.kind];
        if (control) {
            return {
                id, production: control, elementId: element.id,
                // Control nodes are named beside their symbol, without a keyword (Table 15).
                header: element.name ? [line('name', element.name)] : [],
                compartments: [], children: [], ports: [], classes: semanticClasses(element),
            };
        }
        const base = elementNode(this.index, element, context, this.options, new Set(), id);
        return { ...base, compartments: [], ports: this.parameters(element, id, false) };
    }

    /** Parameters (directed features) as pins: `in` left, `out` right, `inout` left (Table 15). */
    private parameters(element: ModelElement, nodeId: string, labelInside: boolean): GraphPort[] {
        return this.index.features(element.id)
            .filter(entry => entry.element.direction && entry.element.name && passesFilters(entry.element, this.view.filters))
            .map(entry => {
                const parameter = entry.element;
                const side: PortSide = parameter.direction === 'out' ? 'right' : 'left';
                const id = `${nodeId}.${parameter.name}`;
                this.ports.add(id);
                return {
                    id,
                    production: `param-${side[0]}` as Production,
                    elementId: parameter.id,
                    label: [parameterLabel(parameter, entry.inherited)],
                    direction: parameter.direction,
                    side,
                    dashed: false,
                    labelInside,
                    ports: [],
                    classes: semanticClasses(parameter),
                };
            });
    }

    /**
     * The node or pin a succession, flow or binding end names, relative to the
     * action: `start`, `done`, `terminate#1` and `decide#1` (unnamed nodes, as
     * the language server numbers them), a subaction, or a parameter path.
     */
    private end(
        id: string, root: ModelElement, path: string,
        unnamed: ReadonlyMap<string, readonly ModelElement[]>, childNodes: ReadonlyMap<string, GraphNode>,
    ): string | undefined {
        if (path === 'start') return this.symbol(`${id}.#start`, 'start-node');
        if (path === 'done') return this.symbol(`${id}.#done`, 'done-node');
        const numbered = /^([a-z]+)#(\d+)$/.exec(path);
        if (numbered) {
            const [, keyword, n] = numbered;
            const element = unnamed.get(keyword)?.[Number(n) - 1];
            if (element) return childNodes.get(element.id)?.id;
            return keyword === 'terminate' ? this.symbol(`${id}.#terminate${n}`, 'terminate-node') : undefined;
        }
        // A feature path; a quoted name may itself contain dots ('state1.1'). The longest shown prefix wins.
        const segments = path.replace(/::/g, '.').split('.');
        for (let n = segments.length; n > 0; n--) {
            const candidate = `${id}.${segments.slice(0, n).join('.')}`;
            if (this.ports.has(candidate) || this.ids.has(candidate)) return candidate;
        }
        const resolved = this.index.resolvePath(path.replace(/::/g, '.'), root.id)?.[0];
        return resolved ? childNodes.get(resolved.id)?.id : undefined;
    }

    private symbol(id: string, production: Production): string {
        if (!this.ids.has(id)) {
            this.ids.add(id);
            this.symbols.push({ id, production, header: [], compartments: [], children: [], ports: [], classes: [] });
        }
        return id;
    }

    private connect(connection: ModelConnection, resolve: (path: string) => string | undefined): void {
        const production = PRODUCTIONS[connection.kind];
        if (!production) return;
        const element = this.index.get(connection.elementId);
        if (element && !passesFilters(element, this.view.filters)) return;
        const source = resolve(connection.source);
        const target = resolve(connection.target);
        if (!source || !target || source === target) return;
        const flowProduction: Production = production === 'flow' && element?.kind === 'succession flow' ? 'succession-flow' : production;
        const labels: EdgeLabel[] = production === 'aflow-succession'
            ? guardLabels(connection)
            : connectionLabels(element, connection, flowProduction);
        const id = `${flowProduction}:${source}->${target}`;
        if (this.drawn.has(id)) return;
        this.drawn.add(id);
        this.edges.push({
            id, production: flowProduction, elementId: connection.elementId, source, target, labels,
            layoutReversed: false,
            classes: element ? semanticClasses(element).filter(c => c.startsWith('sysml-meta-')) : [],
        });
    }

    /** The node an edge end belongs to: the end itself, or the node of a pin. */
    private nodeOf(end: string): string {
        return this.ports.has(end) ? end.slice(0, end.lastIndexOf('.')) : end;
    }

    /** Subactions performed by parts, by performer (Table 15 "Perform Actions Swimlanes"). */
    private swimlanes(root: ModelElement, childNodes: ReadonlyMap<string, GraphNode>): Map<string, GraphNode[]> {
        const byPerformer = new Map<string, GraphNode[]>();
        for (const perform of this.index.all()) {
            if (perform.kind !== 'perform action') continue;
            const performer = this.index.owner(perform);
            if (!performer || !/^part\b/.test(performer.kind) || performer.isDefinition) continue;
            const performed = perform.references.map(ref => ref.id).find(ref => ref && childNodes.has(ref));
            if (!performed) continue;
            const list = byPerformer.get(performer.id) ?? [];
            const node = childNodes.get(performed);
            if (node && !list.includes(node)) list.push(node);
            byPerformer.set(performer.id, list);
        }
        return byPerformer;
    }

    /** `part0.part1`: the performer's path from the outermost part usage it is nested in. */
    private performerPath(performer: ModelElement): string {
        const names = [performer.name];
        for (let owner = this.index.owner(performer); owner && /^part\b/.test(owner.kind) && !owner.isDefinition; owner = this.index.owner(owner)) {
            names.unshift(owner.name);
        }
        return names.join('.');
    }

    /** The action and its generals: successions they declare are drawn too. */
    private contextsOf(element: ModelElement): Set<string> {
        const result = new Set<string>();
        const visit = (current: ModelElement): void => {
            if (result.has(current.id)) return;
            result.add(current.id);
            for (const ref of [...current.types, ...current.specializes, ...current.subsets, ...current.redefines]) {
                const general = this.index.get(ref.id);
                if (general) visit(general);
            }
        };
        visit(element);
        return result;
    }
}

const PRODUCTIONS: Readonly<Partial<Record<ModelConnection['kind'], Production>>> = {
    succession: 'aflow-succession', flow: 'flow', binding: 'binding-connection',
};

/** `[guard]` on a conditional succession, `[else]` on the default branch (Table 15). */
function guardLabels(connection: ModelConnection): EdgeLabel[] {
    const guard = connection.isElse ? 'else' : connection.guard;
    return guard ? [{ placement: 'center', lines: [line('edge-label', `[${guard}]`)] }] : [];
}

/** `param1 : ItemDef1`: the parameter's row without the direction keyword, which its pin shows. */
function parameterLabel(element: ModelElement, inherited: boolean): TextLine {
    const row = featureRow({ element, inherited });
    const segments = [...row.segments];
    const first = segments.findIndex(segment => segment.kind === 'kw' && /^(in|out|inout)$/.test(segment.text.trim()));
    if (first >= 0) segments.splice(first, segments[first + 1]?.text === ' ' ? 2 : 1);
    return { role: 'port-label', segments };
}
