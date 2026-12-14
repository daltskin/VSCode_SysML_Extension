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
import { actionBodyRows, actionExpressionSegments, codeSegments, featureRow, type LabelContext } from '../notation/labels';
import { line, type TextLine } from '../notation/text';
import { connectionLabels, elementNode, exposedElements, semanticClasses, viewFrame, type NodeOptions } from './common';
import type { DiagramGraph, EdgeLabel, GraphCompartment, GraphEdge, GraphNode, GraphPort, PortSide } from '../core/graph';
import { passesFilters, type ViewSpec } from './viewSpec';

/** Control node kinds as the language server names them, with their production. */
const CONTROL_NODES: Readonly<Record<string, Production>> = {
    fork: 'fork-node', join: 'join-node', decide: 'decision-node', merge: 'merge-node',
};

/** If and loop actions: drawn with their conditions and bodies even without a name. */
const STRUCTURED = new Set(['if action', 'while loop action', 'for loop action']);

/**
 * The keyword the language server numbers an unnamed node by: `decide#1`,
 * `send#1`, `assign#1`; any other action, an if or a loop among them, is `action#N`.
 */
function numberingKeyword(element: ModelElement): string {
    if (element.kind in CONTROL_NODES) return element.kind;
    const keyword = /^(send|accept|assign) action$/.exec(element.kind);
    return keyword ? keyword[1] : 'action';
}

/** Feature kinds drawn as nodes in an action flow compartment. */
function isFlowNode(element: ModelElement): boolean {
    if (element.isDefinition || element.stateAction) return false;
    return element.kind in CONTROL_NODES || /\baction$/.test(element.kind);
}

export interface ActionFlowOptions extends NodeOptions {
    /**
     * How a loop's body is drawn (8.2.3.17 action-body): `graphical`, its
     * actions and successions as an action flow inside the loop (Table 15,
     * p. 94; the default), or `textual`, its statements as written (pp. 93, 95).
     */
    readonly actionBodies?: 'graphical' | 'textual';
}

export function buildActionFlowView(index: ModelIndex, view: ViewSpec, options: ActionFlowOptions): DiagramGraph {
    const exposed = exposedElements(index, view).filter(element => /\baction( def)?$/.test(element.kind));
    const exposedIds = new Set(exposed.map(element => element.id));
    const roots = exposed.filter(element => {
        for (let owner = index.owner(element); owner; owner = index.owner(owner)) if (exposedIds.has(owner.id)) return false;
        return true;
    });
    const context: LabelContext = { index, viewNamespaceId: view.namespaceId, shown: exposedIds };
    const edges: GraphEdge[] = [];
    const parts = new BoundParts(index, view, options, context, roots[0]);
    const nodes = roots.map(root => new ActionFlow(index, view, options, context, edges, parts).build(root));
    return { frame: viewFrame(index, view), layout: 'actionFlow', nodes: parts.around(nodes), edges };
}

/**
 * Exposed parts whose ports a parameter of the flow is bound to (Table 15
 * "Accept and Send Action Flow": `in :>> receiver = viewPort;`). A part is
 * drawn only with the ports bound to, on the side facing the flow: a part
 * exposed before the first action stands before it, one exposed after it
 * stands after it.
 */
class BoundParts {
    private readonly nodes = new Map<string, GraphNode>();
    private readonly order: ModelElement[];
    private readonly before = new Set<string>();

    constructor(
        private readonly index: ModelIndex,
        view: ViewSpec,
        private readonly options: NodeOptions,
        private readonly context: LabelContext,
        firstAction: ModelElement | undefined,
    ) {
        const exposed = exposedElements(index, view);
        this.order = exposed.filter(element => /^part( def)?$/.test(element.kind));
        const actionAt = firstAction ? exposed.indexOf(firstAction) : -1;
        for (const part of this.order) if (exposed.indexOf(part) < actionAt) this.before.add(part.id);
    }

    /** The pin of a bound port of an exposed part, drawn on demand. */
    portFor(element: ModelElement): string | undefined {
        if (element.kind !== 'port') return undefined;
        const part = this.index.owner(element);
        if (!part || !this.order.some(candidate => candidate.id === part.id)) return undefined;
        const node = this.nodes.get(part.id) ?? {
            ...elementNode(this.index, part, this.context, this.options, new Set(), part.id),
            compartments: [], children: [], ports: [],
        };
        const id = `${part.id}.${element.name}`;
        if (!node.ports.some(port => port.id === id)) {
            const side: PortSide = this.before.has(part.id) ? 'right' : 'left';
            const port: GraphPort = {
                id, production: side === 'right' ? 'port-r' : 'port-l', elementId: element.id,
                label: [line('port-label', element.name)], side, dashed: false, labelInside: false, ports: [],
                classes: semanticClasses(element),
                ...(element.direction ? { direction: element.direction } : {}),
            };
            this.nodes.set(part.id, { ...node, ports: [...node.ports, port] });
        } else {
            this.nodes.set(part.id, node);
        }
        return id;
    }

    /** The diagram's nodes: the bound parts before and after the actions, in the order they are exposed. */
    around(actions: GraphNode[]): GraphNode[] {
        const drawn = (before: boolean): GraphNode[] => this.order
            .filter(part => this.before.has(part.id) === before)
            .map(part => this.nodes.get(part.id))
            .filter((node): node is GraphNode => node !== undefined);
        return [...drawn(true), ...actions, ...drawn(false)];
    }
}

class ActionFlow {
    private readonly ids = new Set<string>();
    private readonly ports = new Set<string>();
    private readonly drawn = new Set<string>();
    private readonly symbols: GraphNode[] = [];

    constructor(
        private readonly index: ModelIndex,
        private readonly view: ViewSpec,
        private readonly options: ActionFlowOptions,
        private readonly context: LabelContext,
        private readonly edges: GraphEdge[],
        private readonly parts?: BoundParts,
    ) {}

    build(root: ModelElement, id = root.id): GraphNode {
        const features = this.index.features(root.id)
            .filter(entry => passesFilters(entry.element, this.view.filters))
            .map(entry => entry.element);
        const children = features.filter(element => isFlowNode(element)
            && (element.name || element.kind in CONTROL_NODES || element.actionExpression !== undefined || STRUCTURED.has(element.kind)));
        const nodeContext: LabelContext = { ...this.context, shown: new Set([...this.context.shown ?? [], root.id]) };
        const childNodes = new Map<string, GraphNode>();
        const unnamed = new Map<string, ModelElement[]>();
        for (const child of children) {
            const childId = `${id}.${child.name || `#${child.symbolId ?? childNodes.size}`}`;
            // Numbered by keyword as the language server names them: `decide#1`, `send#1`, `accept#1`.
            const keyword = numberingKeyword(child);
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
                const target = connection.kind === 'flow' ? resolve(connection.target) : undefined;
                if (target?.endsWith('.payload')) this.showPayloadSource(target, connection.source, childNodes);
            }
        }
        // Parameters bound by their values (`in item scene = trigger.scene;`): a binding, `=`, to what they name.
        this.bindValues(root, id, root, resolve);
        for (const [elementId, node] of [...childNodes]) {
            const bound = this.bindValues(this.index.require(elementId), node.id, root, resolve);
            if (bound.size) {
                const current = childNodes.get(elementId) ?? node;
                childNodes.set(elementId, { ...current, ports: current.ports.map(port => bound.get(port.id) ?? port) });
            }
        }
        const own = this.edges.slice(first);

        // Swimlanes: subactions performed by parts, by performer.
        const performed = this.swimlanes(root, childNodes);
        // The action's own attributes above its action flow, which is then titled (Table 15 "Action with Until Loop").
        const attributes = base.compartments.filter(c => c.production === 'attributes-compartment');
        const compartments: GraphCompartment[] = attributes.length && (childNodes.size || this.symbols.length)
            ? [...attributes, { id: `${id}#action-flow`, production: 'action-flow-compartment', title: 'action flow', rows: [] }]
            : attributes;
        if (!performed.size) {
            return {
                ...base,
                compartments,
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
        return { ...base, compartments, children: lanes, ports: ownPorts, lanes: true };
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
        // An unnamed if or loop action has its keyword only.
        const header = STRUCTURED.has(element.kind) && !element.name ? base.header.slice(0, 1) : base.header;
        if (this.graphicalBody(element)) {
            // The loop body as an action flow of its own (Table 15 "Action with Until Loop (body in graphical notation)").
            const body = new ActionFlow(this.index, this.view, this.options, context, this.edges, this.parts).build(element, id);
            const parts = element.structured ?? {};
            const condition = (production: Production, title: string, value: string | undefined): GraphCompartment[] =>
                value === undefined ? [] : [{ id: `${id}#${production}`, production, title, rows: [line('row', ...codeSegments(value))] }];
            return {
                ...body, header,
                compartments: [
                    ...condition('while-condition', 'while condition', parts.whileCondition),
                    ...condition('iteration', 'for iterator', parts.forIterator),
                    { id: `${id}#loop-body`, production: 'loop-body', title: 'loop body', rows: [] },
                ],
                footer: condition('until-condition', 'until condition', parts.untilCondition),
                ports: this.parameters(element, id, false),
            };
        }
        return { ...base, header, compartments: structuredCompartments(element, id), ports: this.parameters(element, id, false) };
    }

    /** A loop drawn with its body as an action flow: by default, when the body has actions to draw. */
    private graphicalBody(element: ModelElement): boolean {
        if (this.options.actionBodies === 'textual' || !/^(while|for) loop action$/.test(element.kind)) return false;
        return this.index.features(element.id).some(entry => isFlowNode(entry.element));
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
                    label: [parameterLabel(parameter, entry.inherited, element)],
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
        unnamed: ReadonlyMap<string, readonly ModelElement[]>, childNodes: Map<string, GraphNode>,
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
        const pin = segments.length === 2 && this.payloadPin(`${id}.${segments[0]}`, segments[1], childNodes);
        if (pin) return pin;
        for (let n = segments.length; n > 0; n--) {
            const candidate = `${id}.${segments.slice(0, n).join('.')}`;
            if (this.ports.has(candidate) || this.ids.has(candidate)) return candidate;
        }
        const resolved = this.index.resolvePath(path.replace(/::/g, '.'), root.id)?.[0];
        return resolved ? childNodes.get(resolved.id)?.id : undefined;
    }

    /**
     * Bindings from the parameters of `element` (drawn as pins of `nodeId`)
     * whose values name another pin or a bound port; returns those pins
     * relabelled without the value, which the binding now shows.
     */
    private bindValues(
        element: ModelElement, nodeId: string, root: ModelElement, resolve: (path: string) => string | undefined,
    ): Map<string, GraphPort> {
        const relabelled = new Map<string, GraphPort>();
        for (const { element: parameter, inherited } of this.index.features(element.id)) {
            if (!parameter.direction || !parameter.name || parameter.value === undefined) continue;
            const pinId = `${nodeId}.${parameter.name}`;
            if (!this.ports.has(pinId)) continue;
            const path = parameter.value.trim();
            if (!/^[A-Za-z_'][\w.' ]*$/.test(path)) continue;
            let target = this.ports.has(`${root.id}.${path}`) || path.includes('.') ? resolve(path) : undefined;
            if (target && !this.ports.has(target)) target = undefined;
            if (!target) {
                const named = this.index.resolvePath(path.replace(/::/g, '.'), element.id);
                const last = named?.[named.length - 1];
                target = last && last.id !== parameter.id ? this.parts?.portFor(last) : undefined;
            }
            if (!target || target === pinId) continue;
            const id = `binding-connection:${target}->${pinId}`;
            if (this.drawn.has(id)) continue;
            this.drawn.add(id);
            this.edges.push({
                id, production: 'binding-connection', source: target, target: pinId,
                labels: [{ placement: 'center', lines: [line('edge-label', '=')] }], layoutReversed: false, classes: [],
            });
            relabelled.set(pinId, {
                id: pinId, production: `param-${parameter.direction === 'out' ? 'r' : 'l'}` as Production, elementId: parameter.id,
                label: [parameterLabel({ ...parameter, value: undefined }, inherited, element)],
                direction: parameter.direction, side: parameter.direction === 'out' ? 'right' : 'left',
                dashed: false, labelInside: element.id === root.id, ports: [], classes: semanticClasses(parameter),
            });
        }
        return relabelled;
    }

    /**
     * The payload of a send or accept action as a pin, when a flow names it
     * (Table 15 "Accept Action (with succession flow to next action)", "Send
     * Action (with succession flow from other action)"): an accept action's
     * payload (`scene : Scene`) leaves on its right, a send action's
     * `payload` enters on its left.
     */
    private payloadPin(nodeId: string, name: string, childNodes: Map<string, GraphNode>): string | undefined {
        const pinId = `${nodeId}.${name}`;
        if (this.ports.has(pinId)) return pinId;
        const node = [...childNodes.values()].find(candidate => candidate.id === nodeId);
        const element = node?.elementId ? this.index.get(node.elementId) : undefined;
        if (!node || !element || element.actionExpression === undefined) return undefined;
        let label: string;
        let side: PortSide;
        if (element.kind === 'accept action') {
            // `scene : Scene via viewPort`: the payload declaration before `via`, `at`, `after` or `when`.
            const payload = element.actionExpression.split(/\s+\b(?:via|at|after|when)\b/)[0].trim();
            if (!new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(payload)) return undefined;
            label = payload;
            side = 'right';
        } else if (element.kind === 'send action' && name === 'payload') {
            label = 'payload';
            side = 'left';
        } else {
            return undefined;
        }
        this.ports.add(pinId);
        const port: GraphPort = {
            id: pinId, production: `param-${side[0]}` as Production, label: [line('port-label', label)],
            direction: side === 'right' ? 'out' : 'in', side, dashed: false, labelInside: false, ports: [], classes: [],
        };
        childNodes.set(element.id, { ...node, ports: [...node.ports, port] });
        return pinId;
    }

    /**
     * A send action that names no payload of its own shows what flows into
     * its `payload` before the rest (Table 15, p. 98: `shoot.picture via displayPort`).
     */
    private showPayloadSource(pinId: string, source: string, childNodes: Map<string, GraphNode>): void {
        for (const [elementId, node] of childNodes) {
            if (pinId !== `${node.id}.payload`) continue;
            const element = this.index.get(elementId);
            const expression = element?.actionExpression;
            if (element?.kind !== 'send action' || expression === undefined || !/^(via|to)\b|^$/.test(expression.trim())) return;
            const detail = line('detail', ...actionExpressionSegments(`${source} ${expression}`.trim()));
            const header = node.header.length && node.header[node.header.length - 1].role === 'detail'
                ? [...node.header.slice(0, -1), detail] : [...node.header, detail];
            childNodes.set(elementId, { ...node, header });
        }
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

/**
 * `param1 : ItemDef1`: the parameter's row without the direction keyword,
 * which its pin shows. A send or accept action's parameters redefine its
 * standard ones (`in picture :>> payload`); their pins show their own names
 * only (Table 15 "Accept and Send Action Flow").
 */
function parameterLabel(element: ModelElement, inherited: boolean, owner?: ModelElement): TextLine {
    const own = owner && /^(send|accept) action$/.test(owner.kind) ? { ...element, redefines: [], types: [] } : element;
    const row = featureRow({ element: own, inherited });
    const segments = [...row.segments];
    const first = segments.findIndex(segment => segment.kind === 'kw' && /^(in|out|inout)$/.test(segment.text.trim()));
    if (first >= 0) segments.splice(first, segments[first + 1]?.text === ' ' ? 2 : 1);
    return { role: 'port-label', segments };
}

/**
 * An if or loop action's textual compartments, in the order of the Table 15
 * figures: `if condition`, `then body`, `else body`; `while condition`,
 * `loop body`, `until condition`; `for iterator`, `loop body`.
 */
function structuredCompartments(element: ModelElement, nodeId: string): GraphCompartment[] {
    const parts = element.structured;
    if (!parts || !STRUCTURED.has(element.kind)) return [];
    const text = (production: Production, title: string, value: string | undefined): GraphCompartment[] =>
        value === undefined ? [] : [{ id: `${nodeId}#${production}`, production, title, rows: [line('row', ...codeSegments(value))] }];
    const body = (production: Production, title: string, statements: readonly string[] | undefined): GraphCompartment[] =>
        statements === undefined ? [] : [{ id: `${nodeId}#${production}`, production, title, rows: actionBodyRows(statements) }];
    if (element.kind === 'if action') {
        return [
            ...text('if-condition', 'if condition', parts.ifCondition),
            ...body('then-body', 'then body', parts.body ?? []),
            ...body('else-body', 'else body', parts.elseBody),
        ];
    }
    if (element.kind === 'for loop action') {
        return [...text('iteration', 'for iterator', parts.forIterator), ...body('loop-body', 'loop body', parts.body ?? [])];
    }
    return [
        ...text('while-condition', 'while condition', parts.whileCondition),
        ...body('loop-body', 'loop body', parts.body ?? []),
        ...text('until-condition', 'until condition', parts.untilCondition),
    ];
}
