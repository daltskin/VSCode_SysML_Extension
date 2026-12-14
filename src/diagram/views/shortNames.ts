/**
 * Short names in diagrams: `Vehicles::Powertrain::Engine` is drawn as `Engine`.
 *
 * Models with deep package hierarchies make the qualified names in name
 * compartments, typings, specializations and compartment rows so long that
 * the nodes, and so the whole diagram, grow far wider than their content.
 * With the `sysml.diagrams.qualifiedNames` setting at `short`, every qualified
 * name in a diagram's text is cut down to its last segment after the view
 * builders have run, so the views themselves keep following Table 4.
 *
 * Left as written: keywords (`::>` is a keyword segment), string literals, and
 * the expose and filter clauses of the view frame, which name what the view shows.
 * Feature chains (`a.b.c`) are not namespaces and are not touched.
 */

import type { DiagramGraph, EdgeLabel, GraphCompartment, GraphNode, GraphPort, ViewFrame } from '../core/graph';
import type { TextLine, TextSegment } from '../notation/text';

export type QualifiedNames = 'full' | 'short';

/** A name: a basic identifier or a quoted unrestricted name (KerML 8.2.2.1). */
const NAME = String.raw`(?:[A-Za-z_]\w*|'(?:[^'\\]|\\.)*')`;
/** Two or more names joined by `::`. A trailing `::>` or `::*` is not a name and is left alone. */
const QUALIFIED = new RegExp(String.raw`${NAME}(?:\s*::\s*${NAME})+`, 'g');
const LAST_NAME = new RegExp(String.raw`${NAME}$`);
/** String literals, kept as they are. */
const STRING_LITERAL = /("(?:[^"\\]|\\.)*")/;

/** `A::B::'C d'` → `'C d'`; text with no qualified name is returned unchanged. */
export function shortenQualifiedNames(text: string): string {
    if (!text.includes('::')) return text;
    return text.split(STRING_LITERAL)
        .map((part, i) => i % 2 === 1 ? part : part.replace(QUALIFIED, qualified => LAST_NAME.exec(qualified)?.[0] ?? qualified))
        .join('');
}

function segment(value: TextSegment): TextSegment {
    if (value.kind === 'kw') return value;
    const text = shortenQualifiedNames(value.text);
    return text === value.text ? value : { ...value, text };
}

function textLine(value: TextLine): TextLine {
    if (value.role === 'frame-info') return value;
    return { ...value, segments: value.segments.map(segment) };
}

const lines = (values: readonly TextLine[]): TextLine[] => values.map(textLine);

function compartment(value: GraphCompartment): GraphCompartment {
    return { ...value, rows: lines(value.rows) };
}

function port(value: GraphPort): GraphPort {
    return { ...value, label: lines(value.label), ports: value.ports.map(port) };
}

function node(value: GraphNode): GraphNode {
    return {
        ...value,
        header: lines(value.header),
        compartments: value.compartments.map(compartment),
        ...(value.footer ? { footer: value.footer.map(compartment) } : {}),
        children: value.children.map(node),
        ports: value.ports.map(port),
    };
}

function edgeLabel(value: EdgeLabel): EdgeLabel {
    return { ...value, lines: lines(value.lines) };
}

function frame(value: ViewFrame): ViewFrame {
    return { ...value, tab: lines(value.tab), infoBottomRight: lines(value.infoBottomRight) };
}

/** The graph with every qualified name in its text shown by its last segment. */
export function withShortNames(graph: DiagramGraph): DiagramGraph {
    return {
        ...graph,
        frame: frame(graph.frame),
        nodes: graph.nodes.map(node),
        edges: graph.edges.map(edge => ({ ...edge, labels: edge.labels.map(edgeLabel) })),
    };
}
