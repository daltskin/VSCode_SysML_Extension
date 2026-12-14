/**
 * The diagram graph a view builder produces: what is shown and with which
 * BNF production, with all text already formatted. Geometry is added later by
 * the layout; shapes and markers come from the notation catalogue.
 */

import type { Direction } from '../model/modelIndex';
import type { Production } from '../notation/catalogue';
import type { TextLine } from '../notation/text';

export type DiagramLayoutKind = 'tree' | 'nested' | 'interconnection' | 'actionFlow' | 'stateTransition' | 'sequence';

export interface DiagramGraph {
    readonly frame: ViewFrame;
    readonly layout: DiagramLayoutKind;
    readonly nodes: readonly GraphNode[];
    readonly edges: readonly GraphEdge[];
    /** How to lay the graph out, from the settings (or a Markdown fence); a view's own choice in its layout file wins. */
    readonly layoutHints?: LayoutHints;
}

/**
 * `auto`: general views (trees, nesting) grow downwards, flows and
 * interconnections to the right. `down` and `right` force one direction.
 */
export type LayoutDirection = 'auto' | 'down' | 'right';
export const LAYOUT_DIRECTIONS: readonly LayoutDirection[] = ['auto', 'down', 'right'];

/** Room between nodes and between layers: `normal` is the layout's own metrics. */
export type LayoutSpacing = 'compact' | 'normal' | 'spacious';
export const LAYOUT_SPACINGS: readonly LayoutSpacing[] = ['compact', 'normal', 'spacious'];

export interface LayoutHints {
    readonly direction?: LayoutDirection;
    readonly spacing?: LayoutSpacing;
    /** Break long chains into rows or columns (`sysml.diagrams.wrapLongFlows`). */
    readonly wrap?: boolean;
    /** Pack boxes not connected to each other in rows (`sysml.diagrams.packUnconnected`). */
    readonly pack?: boolean;
    /** Width over height that wrapping and packing aim for (`sysml.diagrams.aspectRatio`). */
    readonly aspectRatio?: number;
}

export interface ViewFrame {
    /** Id of the view usage, or of the automatic view. */
    readonly viewId: string;
    readonly production: 'framed-view' | 'frameless-view';
    /** View frame name compartment, e.g. «view» overview : GeneralView. */
    readonly tab: readonly TextLine[];
    /** Top-right info compartment: expose and filter clauses. */
    readonly infoTopRight: readonly TextLine[];
    /** Bottom-right info compartment: metadata block (title block). */
    readonly infoBottomRight: readonly TextLine[];
}

export interface GraphNode {
    /** Unique within the diagram. For nested usages, a feature path, e.g. "Vehicle.engine". */
    readonly id: string;
    readonly production: Production;
    readonly elementId?: string;
    /** Name compartment lines. */
    readonly header: readonly TextLine[];
    /** Textual compartments in stack order. */
    readonly compartments: readonly GraphCompartment[];
    /**
     * Textual compartments below the graphical compartment, e.g. a loop's
     * `until condition` under its graphical loop body (Table 15, p. 94).
     */
    readonly footer?: readonly GraphCompartment[];
    /** Nodes in the graphical compartment (interconnection, action flow, …). */
    readonly children: readonly GraphNode[];
    readonly ports: readonly GraphPort[];
    /** Semantic CSS classes, e.g. sysml-kind-part, sysml-meta-Safety. */
    readonly classes: readonly string[];
    /**
     * The children are concurrent regions, side by side across the flow with
     * no edges between them (a parallel state, Table 17).
     */
    readonly regions?: boolean;
    /**
     * The children are swimlanes: columns side by side, edge to edge, with the
     * flow running down through them (laneLayout.ts, Table 15).
     */
    readonly lanes?: boolean;
    /** Where the node's context menu can lead (views/decomposition.ts). */
    readonly navigation?: NodeNavigation;
}

export interface NodeNavigation {
    /** The element is typed by a definition with a standard view of the same kind. */
    readonly hasDefinition: boolean;
    /** The element has a view of its own (its standard view, or the kind chosen for it). */
    readonly hasView: boolean;
    /** The element's diagram can be shown as more than one kind ("Show Diagram As…"). */
    readonly showAs?: boolean;
    /** The element is a definition: it can be looked up where it is used. */
    readonly isDefinition: boolean;
}

export interface GraphCompartment {
    readonly id: string;
    readonly production: Production;
    readonly title: string;
    readonly rows: readonly TextLine[];
    /** Rows were omitted: an ellipsis row is shown. */
    readonly truncated?: boolean;
}

export type PortSide = 'left' | 'right' | 'top' | 'bottom';

export interface GraphPort {
    readonly id: string;
    readonly production: Production;
    readonly elementId?: string;
    readonly label: readonly TextLine[];
    readonly direction?: Direction;
    readonly side: PortSide;
    /** Reference port (dashed outline; nested ports only). */
    readonly dashed: boolean;
    /** Label placed inside the owning node (ports of nested parts in an interconnection view). */
    readonly labelInside: boolean;
    readonly ports: readonly GraphPort[];
    readonly classes: readonly string[];
}

export interface GraphEdge {
    readonly id: string;
    readonly production: Production;
    readonly elementId?: string;
    /** Node or port id. */
    readonly source: string;
    readonly target: string;
    readonly labels: readonly EdgeLabel[];
    /**
     * Lay out as if the edge ran target → source, so that e.g. a general
     * definition sits above its specializations while the marker stays at
     * the general end.
     */
    readonly layoutReversed: boolean;
    /**
     * Edges with the same group meet the target at one point, so their
     * markers coincide: one triangle for all specializations of a general
     * (a shared target style, 8.2.3.1).
     */
    readonly targetGroup?: string;
    /**
     * Routed after layout instead of by the layered algorithm, so it does not
     * move nodes (connections between parts of a tree view).
     */
    readonly overlay?: boolean;
    /**
     * Flows drawn on this connection (8.2.3.16 flow-on-connection): a flow
     * node glyph on the line, pointing source → target when `forward`.
     */
    readonly flows?: readonly { readonly forward: boolean; readonly elementId?: string }[];
    readonly classes: readonly string[];
}

export interface EdgeLabel {
    readonly placement: 'center' | 'source' | 'target';
    readonly lines: readonly TextLine[];
}

/** CSS-safe slug: "perform action" → "perform-action". */
export function slug(text: string): string {
    return text.trim().replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
}
