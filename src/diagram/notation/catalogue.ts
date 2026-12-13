/**
 * The SysML v2 graphical notation the document renderer implements, as data.
 *
 * Every visual element is named by its production in the OMG graphical BNF
 * (SysML v2 Part 1, clause 8.2.3; bnf/SysML-graphical-bnf.kgbnf), and records
 * where in the specification its notation is defined. *What* is drawn (shape,
 * corners, dashing, markers, keywords) is decided here; *how* it looks
 * (colours, fonts, stroke widths) is left to the CSS themes.
 */

export type Corner = 'square' | 'rounded';

/** End adornments, named after the BNF reference images. */
export type MarkerKind =
    | 'none'
    | 'triangle-hollow'          // subclassification, subsetting
    | 'triangle-hollow-dots2'    // definition (feature typing)
    | 'triangle-hollow-dots4'    // reference subsetting
    | 'triangle-hollow-bar'      // redefinition
    | 'diamond-filled'           // composite feature membership (at the owner)
    | 'diamond-hollow'           // non-composite feature membership (at the owner)
    | 'arrow-open'               // successions, transitions, perform/exhibit, directed connection
    | 'arrow-filled';            // flows

export type NodeShape =
    | 'rect'           // definitions, usages, packages
    | 'port'           // small square straddling a boundary
    | 'proxy'          // filled dot on a nested part boundary
    | 'start'          // filled circle
    | 'done'           // bull's-eye
    | 'terminate'      // circle with a cross
    | 'bar'            // fork / join
    | 'diamond'        // decision / merge
    | 'dot'            // n-ary connection / association dot
    | 'lifeline'       // sequence view: a head node with a dashed line below it
    | 'actor';         // stick figure, its name below it

/** Category drives the optional CSS header bands; the specification is monochrome. */
export type Category = 'structure' | 'port' | 'behavior' | 'state' | 'view' | 'package' | 'other';

export interface SpecReference {
    /** Clause of the graphical BNF, e.g. "8.2.3.11". */
    readonly clause: string;
    /** Representative-notation table in clause 7, e.g. "Table 9". */
    readonly table?: string;
}

export interface NodeNotation extends SpecReference {
    readonly kind: 'node';
    readonly shape: NodeShape;
    readonly corner: Corner;
    readonly dashed: boolean;
    readonly category: Category;
    /** The kind keyword inside «…», e.g. "part def"; prefixes are added by labels.ts. */
    readonly keyword?: string;
    /** Icon at the top left: the send or accept action flag (8.2.3.17 send-/accept-action-node). */
    readonly icon?: 'send' | 'accept';
}

export interface EdgeNotation extends SpecReference {
    readonly kind: 'edge';
    readonly line: 'solid' | 'dashed';
    /** Adornment at the edge's source end (the end the graph edge starts at). */
    readonly sourceMarker: MarkerKind;
    /** Adornment at the edge's target end. */
    readonly targetMarker: MarkerKind;
    /** Fixed «keyword» label shown on the edge, if any. */
    readonly keyword?: string;
    /** Fixed text label, e.g. "=" on a binding connection. */
    readonly fixedLabel?: string;
}

export interface CompartmentNotation extends SpecReference {
    readonly kind: 'compartment';
    /** Italic, centred compartment title. */
    readonly title: string;
    readonly graphical: boolean;
}

export interface FrameNotation extends SpecReference {
    readonly kind: 'frame';
}

export type Notation = NodeNotation | EdgeNotation | CompartmentNotation | FrameNotation;

const def = (keyword: string, clause: string, table: string | undefined, category: Category): NodeNotation =>
    ({ kind: 'node', shape: 'rect', corner: 'square', dashed: false, keyword, clause, table, category });
const usage = (keyword: string, clause: string, table: string | undefined, category: Category): NodeNotation =>
    ({ kind: 'node', shape: 'rect', corner: 'rounded', dashed: false, keyword, clause, table, category });
const ref = (keyword: string, clause: string, table: string | undefined, category: Category): NodeNotation =>
    ({ kind: 'node', shape: 'rect', corner: 'rounded', dashed: true, keyword, clause, table, category });
const boundary = (shape: NodeShape, clause: string, table: string, category: Category = 'port'): NodeNotation =>
    ({ kind: 'node', shape, corner: 'square', dashed: false, clause, table, category });
const symbol = (shape: NodeShape, clause: string, table?: string): NodeNotation =>
    ({ kind: 'node', shape, corner: 'square', dashed: false, clause, table, category: 'behavior' });
const edge = (
    line: EdgeNotation['line'], sourceMarker: MarkerKind, targetMarker: MarkerKind,
    clause: string, table?: string, extra: Partial<EdgeNotation> = {},
): EdgeNotation => ({ kind: 'edge', line, sourceMarker, targetMarker, clause, table, ...extra });
const compartment = (title: string, clause: string, table?: string, graphical = false): CompartmentNotation =>
    ({ kind: 'compartment', title, clause, table, graphical });

/** Production name → notation. */
export const CATALOGUE = {
    // 8.2.3.5 Namespaces and packages
    'package-node': { kind: 'node', shape: 'rect', corner: 'square', dashed: false, keyword: 'package', clause: '8.2.3.5', table: 'Table 3', category: 'package' },

    // 8.2.3.6 Definition and usage (Table 4). extended-def/-usage also serve as
    // the generic form for kinds without a dedicated production here.
    'extended-def': def('def', '8.2.3.6', 'Table 4', 'other'),
    'extended-usage': usage('usage', '8.2.3.6', 'Table 4', 'other'),
    'subclassification': edge('solid', 'none', 'triangle-hollow', '8.2.3.6', 'Table 4'),
    'subsetting': edge('solid', 'none', 'triangle-hollow', '8.2.3.6', 'Table 4'),
    'definition': edge('solid', 'none', 'triangle-hollow-dots2', '8.2.3.6', 'Table 4'),
    'reference-subsetting': edge('solid', 'none', 'triangle-hollow-dots4', '8.2.3.6', 'Table 4'),
    'redefinition': edge('solid', 'none', 'triangle-hollow-bar', '8.2.3.6', 'Table 4'),
    'composite-feature-membership': edge('solid', 'diamond-filled', 'none', '8.2.3.6', 'Table 4'),
    // A dependency and the relationships drawn like one (satisfy, verify), with «keyword» labels: the
    // Impact Analysis graph (architecture/analysisDiagram.ts). Dashed with an open arrow at the supplier.
    'dependency': edge('dashed', 'none', 'arrow-open', '8.2.3'),
    'noncomposite-feature-membership': edge('solid', 'diamond-hollow', 'none', '8.2.3.6', 'Table 4'),
    'features-compartment': compartment('features', '8.2.3.6', 'Table 4'),
    'variants-compartment': compartment('variants', '8.2.3.6', 'Table 4'),
    'variant-elementusages-compartment': compartment('variant parts', '8.2.3.6', 'Table 4'),

    // 8.2.3.7 Attributes
    'attribute-def': def('attribute def', '8.2.3.7', 'Table 5', 'structure'),
    'attribute': usage('attribute', '8.2.3.7', 'Table 5', 'structure'),
    'attributes-compartment': compartment('attributes', '8.2.3.7', 'Table 5'),

    // 8.2.3.8 Enumerations
    'enumeration-def': def('enum def', '8.2.3.8', 'Table 6', 'structure'),
    'enums-compartment': compartment('enums', '8.2.3.8', 'Table 6'),

    // 8.2.3.9 Occurrences
    'occurrence-def': def('occurrence def', '8.2.3.9', 'Table 7', 'structure'),
    'occurrence': usage('occurrence', '8.2.3.9', 'Table 7', 'structure'),
    'occurrence-ref': ref('occurrence', '8.2.3.9', 'Table 7', 'structure'),
    'occurrences-compartment': compartment('occurrences', '8.2.3.9', 'Table 7'),

    // 8.2.3.9 Sequence view (sequence-view): a lifeline is the head node of an
    // occurrence (sq-part, a rounded rectangle) with a dashed line below it;
    // events on it are proxies (filled dots, sq-proxy); messages run between
    // lifelines (solid, open arrow), successions between events (dashed).
    'lifeline': { kind: 'node', shape: 'lifeline', corner: 'rounded', dashed: false, clause: '8.2.3.9', category: 'structure' },
    'sq-proxy': { kind: 'node', shape: 'proxy', corner: 'square', dashed: false, clause: '8.2.3.9', category: 'structure' },
    'sq-succession': edge('dashed', 'none', 'arrow-open', '8.2.3.9'),

    // 8.2.3.10 Items
    'item-def': def('item def', '8.2.3.10', 'Table 8', 'structure'),
    'item': usage('item', '8.2.3.10', 'Table 8', 'structure'),
    'item-ref': ref('item', '8.2.3.10', 'Table 8', 'structure'),
    'items-compartment': compartment('items', '8.2.3.10', 'Table 8'),

    // 8.2.3.11 Parts (Table 9)
    'part-def': def('part def', '8.2.3.11', 'Table 9', 'structure'),
    'part': usage('part', '8.2.3.11', 'Table 9', 'structure'),
    'part-ref': ref('part', '8.2.3.11', 'Table 9', 'structure'),
    'parts-compartment': compartment('parts', '8.2.3.11', 'Table 9'),
    'directed-features-compartment': compartment('directed features', '8.2.3.11', 'Table 9'),
    'interconnection-compartment': compartment('interconnection', '8.2.3.11', 'Table 9', true),

    // 8.2.3.12 Ports (Table 10)
    'port-def': def('port def', '8.2.3.12', 'Table 10', 'port'),
    'port-usage': usage('port', '8.2.3.12', 'Table 10', 'port'),
    // A port drawn on a boundary: a small square straddling the edge, with a
    // direction glyph (pdh/pdv). Dashed when it is a reference (nested ports only).
    'port-l': boundary('port', '8.2.3.12', 'Table 10'),
    'port-r': boundary('port', '8.2.3.12', 'Table 10'),
    'port-t': boundary('port', '8.2.3.12', 'Table 10'),
    'port-b': boundary('port', '8.2.3.12', 'Table 10'),
    // A port of a nested part usage in an interconnection view may be drawn as a proxy dot.
    'proxy-v': boundary('proxy', '8.2.3.12', 'Table 10'),
    'proxy-h': boundary('proxy', '8.2.3.12', 'Table 10'),
    'ports-compartment': compartment('ports', '8.2.3.12', 'Table 10'),

    // 8.2.3.13 Connections (Table 11)
    'connection-def': def('connection def', '8.2.3.13', 'Table 11', 'structure'),
    'connection': usage('connection', '8.2.3.13', 'Table 11', 'structure'),
    'connection-graphical': edge('solid', 'none', 'none', '8.2.3.13', 'Table 11'),
    'connection-graphical-directed': edge('solid', 'none', 'arrow-open', '8.2.3.13', 'Table 11'),
    // A connection definition drawn as a line between the definitions of its ends, labelled
    // with its name, each end with its role name above and multiplicity below (Table 11, p. 65).
    'connection-def-graphical': edge('solid', 'none', 'none', '8.2.3.13', 'Table 11'),
    'connection-def-graphical-directed': edge('solid', 'none', 'arrow-open', '8.2.3.13', 'Table 11'),
    'n-ary-def-connection-dot': symbol('dot', '8.2.3.13', 'Table 11'),
    'n-ary-def-segment': edge('solid', 'none', 'none', '8.2.3.13', 'Table 11'),
    'binding-connection': edge('solid', 'none', 'none', '8.2.3.13', 'Table 11', { fixedLabel: '=' }),
    'n-ary-connection-dot': symbol('dot', '8.2.3.13', 'Table 11'),
    // A leg of an n-ary connection: a solid line from the dot to an end, with
    // the end's role name above and its multiplicity below at the end.
    'n-ary-segment': edge('solid', 'none', 'none', '8.2.3.13', 'Table 11'),
    'connections-compartment': compartment('connections', '8.2.3.13', 'Table 11'),

    // 8.2.3.14 Interfaces
    'interface-def': def('interface def', '8.2.3.14', 'Table 12', 'structure'),
    'interface': usage('interface', '8.2.3.14', 'Table 12', 'structure'),
    'interface-connection': edge('solid', 'none', 'none', '8.2.3.14', 'Table 12', { keyword: 'interface' }),
    'interfaces-compartment': compartment('interfaces', '8.2.3.14', 'Table 12'),
    'ends-compartment': compartment('ends', '8.2.3.14', 'Table 12'),

    // 8.2.3.15 Allocations
    'allocation-def': def('allocation def', '8.2.3.15', 'Table 13', 'structure'),
    'allocation': usage('allocation', '8.2.3.15', 'Table 13', 'structure'),
    'allocate-relationship': edge('dashed', 'none', 'arrow-open', '8.2.3.15', 'Table 13', { keyword: 'allocate' }),
    'allocations-compartment': compartment('allocations', '8.2.3.15', 'Table 13'),
    // Who performs an action (Table 15, p. 92) and who exhibits a state (Table 17, p. 117).
    'performed-by-compartment': compartment('performed by', '8.2.3.17', 'Table 15'),
    'exhibited-by-compartment': compartment('exhibited by', '8.2.3.18', 'Table 17'),

    // 8.2.3.16 Flows (Table 14)
    'flow-def': def('flow def', '8.2.3.16', 'Table 14', 'behavior'),
    'flow-node': usage('flow', '8.2.3.16', 'Table 14', 'behavior'),
    'flow': edge('solid', 'none', 'arrow-filled', '8.2.3.16', 'Table 14'),
    'succession-flow': edge('dashed', 'none', 'arrow-filled', '8.2.3.16', 'Table 14'),
    'message': edge('solid', 'none', 'arrow-open', '8.2.3.16'),
    'flows-compartment': compartment('flows', '8.2.3.16', 'Table 14'),

    // 8.2.3.17 Actions (Table 15)
    'action-def': def('action def', '8.2.3.17', 'Table 15', 'behavior'),
    'action': usage('action', '8.2.3.17', 'Table 15', 'behavior'),
    'action-ref': ref('action', '8.2.3.17', 'Table 15', 'behavior'),
    'perform-action-usage': usage('perform action', '8.2.3.17', 'Table 15', 'behavior'),
    // Send and accept actions: an action node with a flag at its top left and
    // what it sends or accepts below its name (send-/accept-action-expression).
    'send-action-node': { ...usage('send action', '8.2.3.17', 'Table 15', 'behavior'), icon: 'send' },
    'accept-action-node': { ...usage('accept action', '8.2.3.17', 'Table 15', 'behavior'), icon: 'accept' },
    // Assignment, if and loop actions: action nodes headed «assign», «if» or
    // «loop». An assignment shows `target := value` below its keyword; an if
    // or loop action has its condition, iterator and bodies in textual
    // compartments (if-else-, while-loop-, for-loop-action-node; Table 15
    // "Action with Until/While/For Loop", "If-Then(-Else) Structured Control Action").
    'assign-action-node': usage('assign', '8.2.3.17', 'Table 15', 'behavior'),
    'if-else-action-node': usage('if', '8.2.3.17', 'Table 15', 'behavior'),
    'while-loop-action-node': usage('loop', '8.2.3.17', 'Table 15', 'behavior'),
    'for-loop-action-node': usage('loop', '8.2.3.17', 'Table 15', 'behavior'),
    'if-condition': compartment('if condition', '8.2.3.17', 'Table 15'),
    'then-body': compartment('then body', '8.2.3.17', 'Table 15'),
    'else-body': compartment('else body', '8.2.3.17', 'Table 15'),
    'while-condition': compartment('while condition', '8.2.3.17', 'Table 15'),
    'until-condition': compartment('until condition', '8.2.3.17', 'Table 15'),
    'iteration': compartment('for iterator', '8.2.3.17', 'Table 15'),
    'loop-body': compartment('loop body', '8.2.3.17', 'Table 15'),
    'actions-compartment': compartment('actions', '8.2.3.17', 'Table 15'),
    'perform-actions-compartment': compartment('perform actions', '8.2.3.17', 'Table 15'),
    'parameters-compartment': compartment('parameters', '8.2.3.17', 'Table 15'),
    'action-flow-compartment': compartment('action flow', '8.2.3.17', 'Table 15', true),
    'param-l': boundary('port', '8.2.3.17', 'Table 15', 'behavior'),
    'param-r': boundary('port', '8.2.3.17', 'Table 15', 'behavior'),
    'param-t': boundary('port', '8.2.3.17', 'Table 15', 'behavior'),
    'param-b': boundary('port', '8.2.3.17', 'Table 15', 'behavior'),
    'start-node': symbol('start', '8.2.3.17', 'Table 15'),
    'done-node': symbol('done', '8.2.3.17', 'Table 15'),
    'terminate-node': symbol('terminate', '8.2.3.17', 'Table 15'),
    'fork-node': symbol('bar', '8.2.3.17', 'Table 15'),
    'join-node': symbol('bar', '8.2.3.17', 'Table 15'),
    'decision-node': symbol('diamond', '8.2.3.17', 'Table 15'),
    'merge-node': symbol('diamond', '8.2.3.17', 'Table 15'),
    'aflow-succession': edge('dashed', 'none', 'arrow-open', '8.2.3.17', 'Table 15'),
    'perform-edge': edge('solid', 'none', 'arrow-open', '8.2.3.17', 'Table 9', { keyword: 'perform' }),
    'swimlane': { kind: 'node', shape: 'rect', corner: 'square', dashed: true, keyword: 'performer', clause: '8.2.3.17', table: 'Table 15', category: 'behavior' },

    // 8.2.3.18 States (Table 17)
    'state-def': def('state def', '8.2.3.18', 'Table 17', 'state'),
    'state': usage('state', '8.2.3.18', 'Table 17', 'state'),
    'state-ref': ref('state', '8.2.3.18', 'Table 17', 'state'),
    'exhibit-state-usage': usage('exhibit state', '8.2.3.18', 'Table 17', 'state'),
    'states-compartment': compartment('states', '8.2.3.18', 'Table 17'),
    'state-actions-compartment': compartment('state actions', '8.2.3.18', 'Table 17'),
    'exhibit-states-compartment': compartment('exhibit states', '8.2.3.18', 'Table 17'),
    'state-transition-compartment': compartment('state transition', '8.2.3.18', 'Table 17', true),
    'transition': edge('solid', 'none', 'arrow-open', '8.2.3.18', 'Table 17'),
    'exhibit-edge': edge('solid', 'none', 'arrow-open', '8.2.3.18', 'Table 17', { keyword: 'exhibit' }),

    // 8.2.3.19-21 Calculations, constraints, requirements (shown in compartments for now)
    'calc-def': def('calc def', '8.2.3.19', 'Table 18', 'behavior'),
    'calc': usage('calc', '8.2.3.19', 'Table 18', 'behavior'),
    'calcs-compartment': compartment('calcs', '8.2.3.19', 'Table 18'),
    'constraint-def': def('constraint def', '8.2.3.20', 'Table 19', 'other'),
    'constraint': usage('constraint', '8.2.3.20', 'Table 19', 'other'),
    'constraints-compartment': compartment('constraints', '8.2.3.20', 'Table 19'),
    'requirement-def': def('requirement def', '8.2.3.21', 'Table 20', 'other'),
    'requirement': usage('requirement', '8.2.3.21', 'Table 20', 'other'),
    'requirements-compartment': compartment('requirements', '8.2.3.21', 'Table 20'),

    // Subject, actors and stakeholders of a case or requirement (8.2.3.21,
    // distinguished-parameter): an actor is a stick figure with its name
    // below (actor, first form); subject and stakeholder are «subject» and
    // «stakeholder» usages. Each is joined to its case by a plain line
    // (distinguished-parameter-link).
    'actor': { kind: 'node', shape: 'actor', corner: 'square', dashed: false, clause: '8.2.3.21', table: 'Table 23', category: 'structure' },
    'subject': usage('subject', '8.2.3.21', 'Table 23', 'structure'),
    'stakeholder': usage('stakeholder', '8.2.3.21', 'Table 20', 'structure'),
    'distinguished-parameter-link': edge('solid', 'none', 'none', '8.2.3.21', 'Table 23'),
    'actors-compartment': compartment('actors', '8.2.3.21', 'Table 23'),

    // 8.2.3.25 Use cases: definitions and usages are rectangles like other
    // behaviours (not SysML v1's ellipses); an included use case is
    // «include use case», or an «include» arrow to the use case it includes.
    'use-case-def': def('use case def', '8.2.3.25', 'Table 23', 'behavior'),
    'use-case': usage('use case', '8.2.3.25', 'Table 23', 'behavior'),
    'include-use-case-usage': usage('include use case', '8.2.3.25', 'Table 23', 'behavior'),
    'include-use-case-relationship': edge('solid', 'none', 'arrow-open', '8.2.3.25', 'Table 23', { keyword: 'include' }),

    // 8.2.3.26 Views and viewpoints (Table 24, Table 25)
    'view-def': def('view def', '8.2.3.26', 'Table 24', 'view'),
    'view': usage('view', '8.2.3.26', 'Table 24', 'view'),
    'viewpoint-def': def('viewpoint def', '8.2.3.26', 'Table 24', 'view'),
    'viewpoint': usage('viewpoint', '8.2.3.26', 'Table 24', 'view'),
    'views-compartment': compartment('views', '8.2.3.26', 'Table 24'),
    'exposes-compartment': compartment('exposes', '8.2.3.26', 'Table 24'),
    'filters-compartment': compartment('filters', '8.2.3.26', 'Table 24'),
    'framed-view': { kind: 'frame', clause: '8.2.3.26', table: 'Table 25' },
    'frameless-view': { kind: 'frame', clause: '8.2.3.26', table: 'Table 25' },
    'view-frame-name-compartment': { kind: 'frame', clause: '8.2.3.26', table: 'Table 25' },
    'view-frame-info-compartment-tr': { kind: 'frame', clause: '8.2.3.26', table: 'Table 25' },
    'view-frame-info-compartment-bl': { kind: 'frame', clause: '8.2.3.26', table: 'Table 25' },
    'view-frame-info-compartment-br': { kind: 'frame', clause: '8.2.3.26', table: 'Table 25' },
    'expose-relationship': edge('dashed', 'none', 'arrow-open', '8.2.3.26', 'Table 24', { keyword: 'expose' }),

    // 8.2.3.27 Metadata
    'metadata-def': def('metadata def', '8.2.3.27', 'Table 26', 'other'),
} as const satisfies Record<string, Notation>;

export type Production = keyof typeof CATALOGUE;

export function notationOf(production: Production): Notation {
    return CATALOGUE[production];
}

export function isProduction(name: string): name is Production {
    return Object.prototype.hasOwnProperty.call(CATALOGUE, name);
}

/**
 * Productions from the graphical BNF that the catalogue does not render as an
 * element of their own, with the reason. Together with CATALOGUE this must
 * cover every production listed in productions.json (checked by a test).
 */
export const NOT_RENDERED: Readonly<Record<string, string>> = {
    // Grammar aggregates: alternatives over other productions, no notation of their own.
    'general-node': 'aggregate', 'type-node': 'aggregate', 'namespace-node': 'aggregate',
    'definition-node': 'aggregate', 'usage-node': 'aggregate', 'compartment': 'aggregate',
    'general-relationship': 'aggregate', 'type-relationship': 'aggregate',
    'interconnection-element': 'aggregate', 'interconnection-view': 'aggregate (rendered as the interconnection layout)',
    'general-view': 'aggregate (rendered as the general layout)', 'connection-relationship': 'aggregate',
    'action-flow-element': 'aggregate', 'action-flow-node': 'aggregate', 'action-flow-relationship': 'aggregate',
    'state-transition-element': 'aggregate', 'state-transition-node': 'aggregate',
    'action-flow-view': 'aggregate (rendered as the action flow layout)',
    'state-transition-view': 'aggregate (rendered as the state transition layout)',
    'root-view': 'aggregate (the diagram itself)', 'usage-edge': 'aggregate',
    // Text productions: rendered by labels.ts as part of a name compartment or compartment row.
    'definition-name-with-alias': 'text (labels.ts)', 'usage-name-with-alias': 'text (labels.ts)',
    'el-prefix': 'text (labels.ts)', 'usage-cp': 'text (labels.ts)', 'compartment-stack': 'layout of compartments',
    'part-def-name-compartment': 'text (labels.ts)', 'part-name-compartment': 'text (labels.ts)',
    'port-def-name-compartment': 'text (labels.ts)', 'port-name-compartment': 'text (labels.ts)',
    'port-label': 'text (labels.ts)', 'connection-def-name-compartment': 'text (labels.ts)',
    'connection-name-compartment': 'text (labels.ts)', 'connection-label': 'text (labels.ts)',
    'cdef-label': 'text (labels.ts)', 'cdot-label': 'text (labels.ts)', 'rolename': 'text (labels.ts)',
    'multiplicity': 'text (labels.ts)', 'flow-def-name-compartment': 'text (labels.ts)',
    'flow-name-compartment': 'text (labels.ts)', 'flow-label': 'text (labels.ts)',
    'succession-flow-label': 'text (labels.ts)', 'message-label': 'text (labels.ts)',
    'action-def-name-compartment': 'text (labels.ts)', 'action-name-compartment': 'text (labels.ts)',
    'perform-action-name-compartment': 'text (labels.ts)', 'param-label': 'text (labels.ts)',
    'guard-expression': 'text (labels.ts)', 'state-def-name-compartment': 'text (labels.ts)',
    'state-name-compartment': 'text (labels.ts)', 'exhibit-state-name-compartment': 'text (labels.ts)',
    'transition-label': 'text (labels.ts)', 'trigger-expression': 'text (labels.ts)',
    'view-def-name-compartment': 'text (labels.ts)', 'view-name-compartment': 'text (labels.ts)',
    'viewpoint-def-name-compartment': 'text (labels.ts)', 'viewpoint-name-compartment': 'text (labels.ts)',
    'view-frame-info-contents': 'text (labels.ts)', 'extended-def-name-compartment': 'text (labels.ts)',
    'extended-usage-name-compartment': 'text (labels.ts)',
    'state-subaction-body': 'text (labels.ts)', 'state-subaction-body-textual': 'text (labels.ts)',
    'state-subaction-declaration': 'text (labels.ts)', 'state-do-action': 'text (labels.ts)',
    'state-entry-action': 'text (labels.ts)', 'state-exit-action': 'text (labels.ts)',
    'entry-action-name-comp': 'text (labels.ts)', 'exit-action-name-comp': 'text (labels.ts)',
    'do-action-name-comp': 'text (labels.ts)', 'action-body-textual': 'text (labels.ts)',
    'condition-expression': 'text (labels.ts)', 'iteration-expression': 'text (labels.ts)',
    'send-action-expression': 'text (labels.ts)', 'accept-action-expression': 'text (labels.ts)',
    // Compartment row productions: rendered as rows of their compartment.
    ...Object.fromEntries([
        'features', 'variants', 'parts', 'directed-features', 'ports', 'connections', 'flows', 'actions',
        'perform-actions', 'parameters', 'performed-by', 'states', 'state-actions', 'exhibit-states',
        'successions', 'views', 'viewpoints', 'exposes', 'filters', 'rendering',
    ].flatMap(name => [
        [`${name}-compartment-contents`, 'compartment rows'],
        [`${name}-compartment-element`, 'compartment row'],
    ])),
    'exhibit-states-compartment-element-compartment': 'compartment row',
    // Port geometry variants: one production per side and per glyph; rendered by the port shape.
    'pdh': 'port direction glyph (port shape)', 'pdv': 'port direction glyph (port shape)',
    'parameter': 'drawn as param-l/-r/-t/-b on the action boundary',
    'c-adornment': 'connection end adornments', 'a-property': 'connection end adornment',
    'a-direction': 'connection end adornment', 'a-subsetting': 'connection end adornment',
    'a-redefinition': 'connection end adornment', 'connection-end': 'edge end', 'flow-end-node': 'edge end',
    'msg-end-node': 'edge end', 'state-source': 'edge end', 'performer-node': 'edge end', 'exhibitor': 'edge end',
    'flow-node-r': 'flow node glyph', 'flow-node-l': 'flow node glyph', 'sflow-node-r': 'flow node glyph',
    'sflow-node-l': 'flow node glyph', 'message-node-r': 'flow node glyph', 'message-node-l': 'flow node glyph',
    'connection-definition-elaboration': 'connection def drawn as a node',
    'connection-usage-elaboration': 'connection drawn as a node',
    'expose-r': 'expose variant', 'toplevel-expose-r': 'expose variant', 'recursive-expose-r': 'expose variant',
    'else-branch': 'guard text "else" on a succession',
    'st-succession': 'state succession (drawn as transition)',
    // Deferred (later phases); kept explicit so the gap stays visible.
    'n-ary-connection-def': 'drawn as its n-ary-def-connection-dot and an n-ary-def-segment to each end type (generalView.ts)',
    'cdot-def-label': 'text (labels.ts)',
    'n-ary-connection': 'drawn as its n-ary-connection-dot and an n-ary-segment to each end (interconnectionView.ts)',
    'flow-on-connection': 'drawn as a flow node glyph on its connection line (interconnectionView.ts flowsOnConnections, scene.ts flowGlyph)',
    // Send, accept, assignment, if and loop actions (8.2.3.17).
    'send-action-name-compartment': 'text (labels.ts)', 'accept-action-name-compartment': 'text (labels.ts)',
    'while-loop-action-name-compartment': 'text (labels.ts)', 'for-loop-action-name-compartment': 'text (labels.ts)',
    'ifelse-action-name-compartment': 'text (labels.ts)', 'assign-action-name-compartment': 'text (labels.ts)',
    'action-body': 'aggregate: drawn as action-body-textual (the action-flow-view alternative is not drawn)',
    // Use cases (8.2.3.25) and distinguished parameters (8.2.3.21).
    'use-case-def-name-compartment': 'text (labels.ts)', 'use-case-name-compartment': 'text (labels.ts)',
    'include-use-case-name-compartment': 'text (labels.ts)', 'subject-name': 'text (labels.ts)',
    'actor-name': 'text (labels.ts)', 'stakeholder-name': 'text (labels.ts)', 'distinguished-parameter': 'aggregate',
    'use-cases-compartment': 'deferred: use cases listed as features', 'use-cases-compartment-contents': 'compartment rows',
    'use-cases-compartment-element': 'compartment row', 'include-use-cases-compartment': 'deferred: included use cases drawn as «include» edges',
    'include-use-cases-compartment-contents': 'compartment rows', 'include-use-cases-compartment-element': 'compartment row',
    'includes-compartment': 'deferred: included use cases drawn as «include» edges', 'includes-compartment-contents': 'compartment rows',
    'includes-compartment-element': 'compartment row', 'actors-compartment-contents': 'compartment rows',
    'actors-compartment-element': 'compartment row',
    // Sequence view (8.2.3.9).
    'sequence-view': 'aggregate (rendered as the sequence layout)', 'sequence-compartment': 'deferred: sequence view inside a node',
    'sq-graphical-element': 'aggregate', 'sq-graphical-node': 'aggregate', 'sq-head-node': 'aggregate',
    'sq-graphical-relationship': 'aggregate', 'sq-l-node': 'aggregate',
    'sq-part': 'the head of a lifeline', 'sq-port': 'deferred: ports on a lifeline head',
    'sq-port-label': 'deferred: ports on a lifeline head', 'proxy-label': 'text (labels.ts)', 'succession-label': 'text (labels.ts)',
    'perform-actions-swimlanes': 'rendered as swimlane nodes inside the action (actionFlowView.ts)',
    'entry-action': 'rows of the state actions compartment (Table 17)', 'exit-action': 'rows of the state actions compartment (Table 17)',
    'do-action': 'rows of the state actions compartment (Table 17)',
    'successions-compartment': 'deferred: successions are drawn as edges',
    'viewpoints-compartment': 'deferred', 'rendering-compartment': 'deferred',
};
