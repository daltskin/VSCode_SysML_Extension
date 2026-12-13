/**
 * Maps model elements to graphical BNF productions: which node production
 * draws an element, and which compartment lists it as a feature.
 */

import type { ModelElement } from '../model/modelIndex';
import type { Production } from './catalogue';

const DEFINITIONS: Readonly<Record<string, Production>> = {
    'part def': 'part-def', 'attribute def': 'attribute-def', 'item def': 'item-def', 'port def': 'port-def',
    'connection def': 'connection-def', 'interface def': 'interface-def', 'allocation def': 'allocation-def',
    'flow def': 'flow-def', 'action def': 'action-def', 'state def': 'state-def', 'calc def': 'calc-def',
    'constraint def': 'constraint-def', 'requirement def': 'requirement-def', 'use case def': 'use-case-def',
    'view def': 'view-def', 'viewpoint def': 'viewpoint-def', 'metadata def': 'metadata-def',
    'enum def': 'enumeration-def', 'enumeration def': 'enumeration-def', 'occurrence def': 'occurrence-def',
};

const USAGES: Readonly<Record<string, Production>> = {
    'part': 'part', 'attribute': 'attribute', 'item': 'item', 'port': 'port-usage', 'connection': 'connection',
    'interface': 'interface', 'allocation': 'allocation', 'flow': 'flow-node', 'action': 'action',
    'perform action': 'perform-action-usage', 'state': 'state', 'exhibit state': 'exhibit-state-usage',
    'calc': 'calc', 'constraint': 'constraint', 'requirement': 'requirement', 'use case': 'use-case',
    'view': 'view', 'viewpoint': 'viewpoint', 'occurrence': 'occurrence',
    'send action': 'send-action-node', 'accept action': 'accept-action-node',
    'assign action': 'assign-action-node', 'if action': 'if-else-action-node',
    'while loop action': 'while-loop-action-node', 'for loop action': 'for-loop-action-node',
    'actor': 'actor', 'subject': 'subject', 'stakeholder': 'stakeholder', 'include use case': 'include-use-case-usage',
};

const REFERENCES: Readonly<Partial<Record<Production, Production>>> = {
    'part': 'part-ref', 'item': 'item-ref', 'action': 'action-ref', 'state': 'state-ref', 'occurrence': 'occurrence-ref',
};

/** The node production that draws an element. */
export function nodeProduction(element: ModelElement): Production {
    if (element.kind === 'package' || element.kind === 'library package') return 'package-node';
    if (element.isDefinition) return DEFINITIONS[element.kind] ?? 'extended-def';
    const usage = USAGES[element.kind] ?? 'extended-usage';
    return element.isReference ? REFERENCES[usage] ?? usage : usage;
}

const COMPARTMENTS: Readonly<Record<string, Production>> = {
    'attribute': 'attributes-compartment', 'port': 'ports-compartment', 'part': 'parts-compartment',
    'item': 'items-compartment', 'perform action': 'perform-actions-compartment', 'action': 'actions-compartment',
    'send action': 'actions-compartment', 'accept action': 'actions-compartment',
    'assign action': 'actions-compartment', 'if action': 'actions-compartment',
    'while loop action': 'actions-compartment', 'for loop action': 'actions-compartment',
    'state': 'states-compartment', 'exhibit state': 'exhibit-states-compartment',
    'connection': 'connections-compartment', 'interface': 'interfaces-compartment', 'flow': 'flows-compartment', 'succession flow': 'flows-compartment', 'message': 'flows-compartment',
    'occurrence': 'occurrences-compartment', 'requirement': 'requirements-compartment',
    'constraint': 'constraints-compartment', 'calc': 'calcs-compartment', 'allocation': 'allocations-compartment',
    'view': 'views-compartment', 'enum': 'enums-compartment', 'enumeration': 'enums-compartment',
    'actor': 'actors-compartment',
};

const BEHAVIOR_KINDS = /\b(action|calc|state|use case|analysis|verification|requirement|constraint|concern)\b/;

export interface CompartmentChoice {
    readonly production: Production;
    readonly title: string;
}

/** The compartment of `owner` that lists `feature`. */
export function compartmentOf(owner: ModelElement, feature: ModelElement, ownerIsVariation = owner.isVariation): CompartmentChoice {
    if (ownerIsVariation) {
        // `variant part1;` names an existing usage: listed under "variants" (Table 4).
        if (feature.kind === 'ref' || !feature.kind) return { production: 'variants-compartment', title: 'variants' };
        return { production: 'variant-elementusages-compartment', title: `variant ${plural(feature.kind)}` };
    }
    if (feature.isEnd) return { production: 'ends-compartment', title: 'ends' };
    if (feature.direction) {
        return BEHAVIOR_KINDS.test(owner.kind)
            ? { production: 'parameters-compartment', title: 'parameters' }
            : { production: 'directed-features-compartment', title: 'directed features' };
    }
    const production = COMPARTMENTS[feature.kind] ?? 'features-compartment';
    return { production, title: COMPARTMENT_TITLES[production] ?? 'features' };
}

const COMPARTMENT_TITLES: Readonly<Partial<Record<Production, string>>> = {
    'attributes-compartment': 'attributes', 'ports-compartment': 'ports', 'parts-compartment': 'parts',
    'items-compartment': 'items', 'perform-actions-compartment': 'perform actions', 'actions-compartment': 'actions',
    'states-compartment': 'states', 'exhibit-states-compartment': 'exhibit states',
    'connections-compartment': 'connections', 'interfaces-compartment': 'interfaces', 'flows-compartment': 'flows',
    'occurrences-compartment': 'occurrences', 'requirements-compartment': 'requirements',
    'constraints-compartment': 'constraints', 'calcs-compartment': 'calcs', 'allocations-compartment': 'allocations',
    'views-compartment': 'views', 'enums-compartment': 'enums', 'features-compartment': 'features',
    'actors-compartment': 'actors',
};

export function plural(kind: string): string {
    if (kind.endsWith('sis')) return `${kind.slice(0, -3)}ses`;
    if (/(s|x|ch|sh)$/.test(kind)) return `${kind}es`;
    return `${kind}s`;
}

/** Whether `kind` is behavioral (owns parameters rather than directed features). */
export function isBehaviorKind(kind: string): boolean {
    return BEHAVIOR_KINDS.test(kind);
}
