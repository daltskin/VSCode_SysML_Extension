/**
 * State Transition View (8.2.3.18, Table 17). Each exposed state or state
 * definition is drawn with its graphical "state transition" compartment: its
 * substates, nested to a depth, and the transitions between them.
 *
 * - A state lists its `entry`, `do` and `exit` actions in a "state actions"
 *   compartment, keywords bold (Table 17 "State with entry, do and exit
 *   actions").
 * - `entry; then s;` is a transition from a start symbol to `s`; a
 *   transition to `done` ends at a done symbol (Table 17 "State with
 *   Graphical Compartment … (sequential states)").
 * - A transition is solid with an open arrow, labelled
 *   `trigger[guard] / effect` (Table 17 "Transition").
 * - A `parallel` state shows «parallel» and its substates side by side as
 *   regions, with no transitions between them (Table 17 "… (parallel
 *   states)").
 *
 * Node ids are feature paths (`Pkg::s1.s2`).
 */

import type { ModelConnection, ModelElement, ModelIndex } from '../model/modelIndex';
import type { Production } from '../notation/catalogue';
import { actionExpressionSegments, type LabelContext } from '../notation/labels';
import { line, seg, type TextLine, type TextSegment } from '../notation/text';
import { elementNode, exposedElements, semanticClasses, viewFrame, type NodeOptions } from './common';
import type { DiagramGraph, EdgeLabel, GraphCompartment, GraphEdge, GraphNode } from '../core/graph';
import { passesFilters, type ViewSpec } from './viewSpec';

export interface StateTransitionOptions extends NodeOptions {
    /** Levels of substates drawn inside an exposed state. */
    readonly stateDepth?: number;
}

const DEFAULT_DEPTH = 4;

function isState(element: ModelElement): boolean {
    return /^(exhibit )?state$/.test(element.kind);
}

export function buildStateTransitionView(index: ModelIndex, view: ViewSpec, options: StateTransitionOptions): DiagramGraph {
    const depth = options.stateDepth ?? DEFAULT_DEPTH;
    const exposed = exposedElements(index, view).filter(element => /^(exhibit )?state( def)?$/.test(element.kind));
    const exposedIds = new Set(exposed.map(element => element.id));
    const roots = exposed.filter(element => {
        for (let owner = index.owner(element); owner; owner = index.owner(owner)) if (exposedIds.has(owner.id)) return false;
        return true;
    });
    const context: LabelContext = { index, viewNamespaceId: view.namespaceId, shown: exposedIds };
    const edges: GraphEdge[] = [];
    const drawn = new Set<string>();

    const stateNode = (element: ModelElement, id: string, level: number, nested: boolean): GraphNode => {
        const nodeContext: LabelContext = nested && element.ownerId
            ? { ...context, shown: new Set([...exposedIds, element.ownerId]) }
            : context;
        const base = elementNode(index, element, nodeContext, options, new Set(), id);
        const actions = stateActions(index, element);
        const header = element.isParallel ? [...base.header, line('keyword', '«parallel»')] : base.header;
        const substates = level < depth
            ? index.features(element.id)
                .map(entry => entry.element)
                .filter(child => isState(child) && child.name && passesFilters(child, view.filters))
            : [];
        const children = new Map<string, GraphNode>();
        const symbols: GraphNode[] = [];
        for (const child of substates) children.set(child.name, stateNode(child, `${id}.${child.name}`, level + 1, true));

        const symbol = (suffix: string, production: Production): string => {
            const symbolId = `${id}.#${suffix}`;
            if (!symbols.some(s => s.id === symbolId)) {
                symbols.push({ id: symbolId, production, header: [], compartments: [], children: [], ports: [], classes: [] });
            }
            return symbolId;
        };
        const end = (path: string): string | undefined => {
            if (path === 'done') return symbol('done', 'done-node');
            if (!path) return symbol('start', 'start-node');
            // A quoted name may contain dots ('state1.1'): the whole name first, then its first segment.
            const node = children.get(path) ?? children.get(path.replace(/::/g, '.').split('.')[0]);
            return node?.id;
        };
        if (children.size && !element.isParallel) {
            for (const contextId of contextsOf(index, element)) {
                for (const connection of index.connections) {
                    if (connection.contextId !== contextId) continue;
                    // `state a; then state b;` is a succession between states, drawn as a transition (BNF st-succession).
                    if (connection.kind !== 'transition' && connection.kind !== 'entryTransition' && connection.kind !== 'succession') continue;
                    const transition = index.get(connection.elementId);
                    if (transition && !passesFilters(transition, view.filters)) continue;
                    const source = end(connection.kind === 'entryTransition' ? '' : connection.source);
                    const target = end(connection.target);
                    if (!source || !target) continue;
                    const labels = transitionLabels(connection);
                    const edgeId = `transition:${source}->${target}:${labels.map(l => l.lines.map(lineKey).join('|')).join('')}`;
                    if (drawn.has(edgeId)) continue;
                    drawn.add(edgeId);
                    edges.push({
                        id: edgeId, production: 'transition', elementId: connection.elementId, source, target, labels,
                        layoutReversed: false,
                        classes: transition ? semanticClasses(transition).filter(c => c.startsWith('sysml-meta-')) : [],
                    });
                }
            }
        }
        return {
            ...base,
            header,
            compartments: actions.length ? [actionsCompartment(id, actions)] : [],
            children: [...symbols, ...children.values()],
            ports: [],
            classes: element.isParallel ? [...base.classes, 'sysml-parallel'] : base.classes,
            ...(element.isParallel ? { regions: true } : {}),
        };
    };

    const nodes = roots.map(root => stateNode(root, root.id, 0, false));
    return { frame: viewFrame(index, view), layout: 'stateTransition', nodes, edges };
}

/** `entry action1`, `do action2`, `exit action3` (Table 17), in that order. */
function stateActions(index: ModelIndex, state: ModelElement): TextLine[] {
    const order = { entry: 0, do: 1, exit: 2 };
    return index.features(state.id)
        .map(entry => entry.element)
        .filter((element): element is ModelElement & { stateAction: 'entry' | 'do' | 'exit' } =>
            !!element.stateAction && (!!element.name || element.actionExpression !== undefined))
        .sort((a, b) => order[a.stateAction] - order[b.stateAction])
        .map(element => {
            // The action as written after the keyword: its own name, or the one it references (`entry action1;`).
            const segments: TextSegment[] = [seg(element.stateAction, 'kw'), seg(' ')];
            if (element.actionExpression !== undefined) {
                // `entry send x to p`, `do accept r : Reply` (8.2.2.18.2 StateActionUsage).
                segments.push(seg(element.kind === 'send action' ? 'send' : 'accept', 'kw'), seg(' '), ...actionExpressionSegments(element.actionExpression));
                return { role: 'row', segments };
            }
            segments.push(seg(element.name, 'name'));
            if (element.hasDeclaredName && element.types.length) {
                segments.push(seg(' : '), seg(element.types.map(type => type.text).join(', '), 'type'));
            }
            return { role: 'row', segments };
        });
}

function actionsCompartment(nodeId: string, rows: TextLine[]): GraphCompartment {
    return { id: `${nodeId}#state-actions`, production: 'state-actions-compartment', title: 'state actions', rows };
}

/** `trigger[guard] / effect` (Table 17 "Transition"); each part only when present. */
function transitionLabels(connection: ModelConnection): EdgeLabel[] {
    const text = `${connection.trigger ?? ''}${connection.guard ? `[${connection.guard}]` : ''}${connection.effect ? ` / ${connection.effect}` : ''}`;
    return text ? [{ placement: 'center', lines: [line('edge-label', text)] }] : [];
}

function lineKey(value: TextLine): string {
    return value.segments.map(s => s.text).join('');
}

/** The state and its generals: transitions they declare are drawn too. */
function contextsOf(index: ModelIndex, element: ModelElement): Set<string> {
    const result = new Set<string>();
    const visit = (current: ModelElement): void => {
        if (result.has(current.id)) return;
        result.add(current.id);
        for (const ref of [...current.types, ...current.specializes, ...current.subsets, ...current.redefines]) {
            const general = index.get(ref.id);
            if (general) visit(general);
        }
    };
    visit(element);
    return result;
}
