/**
 * Sequence View (StandardViewDefinitions::SequenceView; graphical BNF
 * 8.2.3.9 `sequence-view`). The occurrences of the exposed element are
 * lifelines side by side: a head node (`sq-part`, the occurrence's name
 * compartment) with a dashed line below it. Messages (`message m of P from
 * a.e1 to b.e2;`, 8.2.3.16) run between the lifelines from top to bottom;
 * a message end that names an event occurrence of a lifeline is drawn as a
 * proxy on it (`sq-proxy`, a filled dot with the event's name). Successions
 * between events (`first a.e1 then a.e2;`) are dashed with an open arrow
 * (`sq-succession`).
 *
 * The order of the messages is their order in the model, adjusted so that a
 * message whose event follows another event by a succession comes after it.
 *
 * Node ids are feature paths (`Pkg::Context.client`), port ids those of the
 * events (`Pkg::Context.client.sendReq`).
 */

import type { ModelConnection, ModelElement, ModelIndex } from '../model/modelIndex';
import { nameCompartment, type LabelContext } from '../notation/labels';
import { line, seg, type TextLine } from '../notation/text';
import { exposedElements, semanticClasses, viewFrame, type NodeOptions } from './common';
import type { DiagramGraph, GraphEdge, GraphNode, GraphPort } from '../core/graph';
import { passesFilters, type ViewSpec } from './viewSpec';

/** Kinds drawn as lifelines: occurrences and the kinds of occurrence that have a life of their own. */
const LIFELINE_KINDS = /^(part|occurrence|item|actor|subject)$/;

export function buildSequenceView(index: ModelIndex, view: ViewSpec, _options: NodeOptions): DiagramGraph {
    void _options;
    const contexts = sequenceContexts(index, view);
    const contextIds = new Set(contexts.map(context => context.id));
    const messages = index.connections.filter(connection => connection.isMessage && contextIds.has(connection.contextId));
    const labelContext: LabelContext = { index, viewNamespaceId: view.namespaceId, shown: contextIds };

    interface Lifeline { readonly id: string; readonly element: ModelElement; readonly events: Map<string, GraphPort> }
    const lifelines = new Map<string, Lifeline>();
    const order: string[] = [];
    const lifelineOf = (context: ModelElement, element: ModelElement): Lifeline => {
        const id = `${context.id}.${element.name}`;
        let lifeline = lifelines.get(id);
        if (!lifeline) {
            lifeline = { id, element, events: new Map() };
            lifelines.set(id, lifeline);
            order.push(id);
        }
        return lifeline;
    };
    // The context's occurrences, in model order, are its lifelines, also those no message reaches.
    for (const context of contexts) {
        for (const entry of index.features(context.id)) {
            const feature = entry.element;
            if (feature.name && !feature.isDefinition && LIFELINE_KINDS.test(feature.kind) && passesFilters(feature, view.filters)) {
                lifelineOf(context, feature);
            }
        }
    }

    /** A message or succession end: the lifeline it is on and the event proxy, if it names one. */
    const endOf = (connection: ModelConnection, path: string): { lifeline: Lifeline; port?: GraphPort } | undefined => {
        const context = index.get(connection.contextId);
        const chain = context ? index.resolvePath(path, context.id) : undefined;
        if (!context || !chain?.length) return undefined;
        const lifeline = lifelineOf(context, chain[0]);
        if (chain.length === 1) return { lifeline };
        const event = chain[chain.length - 1];
        const portId = `${lifeline.id}.${chain.slice(1).map(element => element.name).join('.')}`;
        let port = lifeline.events.get(portId);
        if (!port) {
            port = {
                id: portId, production: 'sq-proxy', elementId: event.id, label: [line('port-label', seg(event.name, 'name'))],
                side: 'right', dashed: false, labelInside: false, ports: [], classes: semanticClasses(event),
            };
            lifeline.events.set(portId, port);
        }
        return { lifeline, port };
    };

    const edges: GraphEdge[] = [];
    for (const message of sequenceOrder(index, messages)) {
        const source = endOf(message, message.source);
        const target = endOf(message, message.target);
        if (!source || !target) continue;
        const element = index.get(message.elementId);
        edges.push({
            id: `message:${message.elementId ?? `${message.source}->${message.target}`}`,
            production: 'message',
            elementId: message.elementId,
            source: source.port?.id ?? source.lifeline.id,
            target: target.port?.id ?? target.lifeline.id,
            labels: [{ placement: 'center', lines: [messageLabel(element, message)] }],
            layoutReversed: false,
            classes: ['sysml-message'],
        });
    }
    // Successions between events drawn on the lifelines.
    const ports = new Map([...lifelines.values()].flatMap(lifeline => [...lifeline.events.entries()]));
    for (const succession of index.connections) {
        if (succession.kind !== 'succession' || !contextIds.has(succession.contextId)) continue;
        const context = index.get(succession.contextId);
        if (!context) continue;
        const portId = (path: string): string | undefined => {
            const chain = index.resolvePath(path, context.id);
            return chain && chain.length > 1 ? `${context.id}.${chain.map(element => element.name).join('.')}` : undefined;
        };
        const source = portId(succession.source);
        const target = portId(succession.target);
        if (!source || !target || !ports.has(source) || !ports.has(target)) continue;
        edges.push({
            id: `sq-succession:${source}->${target}`,
            production: 'sq-succession',
            elementId: succession.elementId,
            source, target,
            labels: succession.name ? [{ placement: 'center', lines: [line('edge-label', succession.name)] }] : [],
            layoutReversed: false,
            classes: ['sysml-succession'],
        });
    }

    const nodes: GraphNode[] = order.map(id => {
        const lifeline = lifelines.get(id) as Lifeline;
        return {
            id,
            production: 'lifeline',
            elementId: lifeline.element.id,
            header: nameCompartment(lifeline.element, labelContext),
            compartments: [],
            children: [],
            ports: [...lifeline.events.values()],
            classes: semanticClasses(lifeline.element),
        };
    });
    return { frame: viewFrame(index, view), layout: 'sequence', nodes, edges };
}

/** The elements whose messages the view shows: what it exposes, or for an automatic view its element. */
function sequenceContexts(index: ModelIndex, view: ViewSpec): ModelElement[] {
    const exposed = exposedElements(index, view);
    const targets = view.exposes.map(expose => index.get(expose.targetId)).filter((element): element is ModelElement => !!element);
    const result = new Map<string, ModelElement>();
    for (const element of [...targets, ...exposed]) result.set(element.id, element);
    return [...result.values()];
}

/** `m of Payload`, `of Payload` or `m` (message-label, 8.2.3.16). */
function messageLabel(element: ModelElement | undefined, message: ModelConnection): TextLine {
    const name = element?.name ?? message.name;
    const segments = [
        ...(name ? [seg(name, 'name')] : []),
        ...(message.itemType ? [seg(name ? ' of ' : 'of ', 'kw'), seg(message.itemType, 'type')] : []),
    ];
    return line('edge-label', ...(segments.length ? segments : [seg('«message»')]));
}

/**
 * Messages in model order, moved after the messages whose events precede
 * theirs by a succession (`first a.e1 then a.e2;`). Kahn's algorithm, taking
 * the earliest message in model order among those ready.
 */
export function sequenceOrder(index: ModelIndex, messages: readonly ModelConnection[]): ModelConnection[] {
    const position = (message: ModelConnection): number => {
        const range = index.get(message.elementId)?.range;
        return range ? range.start.line * 10000 + range.start.character : Number.MAX_SAFE_INTEGER;
    };
    const sorted = messages.map((message, i) => ({ message, key: position(message), i }))
        .sort((a, b) => a.key - b.key || a.i - b.i)
        .map(entry => entry.message);
    const eventsOf = (message: ModelConnection): string[] => [message.source, message.target]
        .map(path => `${message.contextId}|${path}`);
    const before = new Map<string, Set<string>>();
    for (const succession of index.connections) {
        if (succession.kind !== 'succession') continue;
        const from = `${succession.contextId}|${succession.source}`;
        const to = `${succession.contextId}|${succession.target}`;
        if (!before.has(to)) before.set(to, new Set());
        before.get(to)?.add(from);
    }
    // Message i must follow message j when an event of i is preceded by an event of j.
    const preds = sorted.map(message => {
        const required = new Set(eventsOf(message).flatMap(event => [...before.get(event) ?? []]));
        return new Set(sorted.map((other, j) => (other !== message && eventsOf(other).some(event => required.has(event)) ? j : -1)).filter(j => j >= 0));
    });
    const done = new Set<number>();
    const result: ModelConnection[] = [];
    while (result.length < sorted.length) {
        let next = sorted.findIndex((_, i) => !done.has(i) && [...preds[i]].every(j => done.has(j)));
        // A cycle of successions: take the earliest left, in model order.
        if (next < 0) next = sorted.findIndex((_, i) => !done.has(i));
        done.add(next);
        result.push(sorted[next]);
    }
    return result;
}
