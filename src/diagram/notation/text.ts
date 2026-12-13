/**
 * Formatted text as the renderer handles it: lines of segments. A segment's
 * kind becomes a CSS class, so a theme decides e.g. that keywords inside
 * compartment rows are bold (as in the specification's figures).
 */

/** Role of a line; becomes `sysml-line--<role>`. */
export type LineRole =
    | 'keyword'            // «part def»
    | 'name'               // PartDef1, part1 : PartDef1 [2]
    | 'detail'             // subsets part1, redefines part1 = part2
    | 'compartment-title'  // attributes, perform actions
    | 'row'                // compartment row
    | 'ellipsis'           // … (more content hidden)
    | 'edge-label'         // «connection» c1 : Conn, [guard], =
    | 'end-label'          // multiplicity / role name at an edge end
    | 'port-label'         // p1 : PortDef1
    | 'frame-tab'          // «view» name : ViewDef
    | 'frame-info';        // expose …, metadata block

/** Kind of a segment; becomes `sysml-text-<kind>` (`sysml-text-kw` for keywords). */
export type SegmentKind = 'plain' | 'kw' | 'name' | 'type' | 'prefix' | 'value';

export interface TextSegment {
    readonly text: string;
    readonly kind: SegmentKind;
}

export interface TextLine {
    readonly role: LineRole;
    readonly segments: readonly TextSegment[];
}

export const seg = (text: string, kind: SegmentKind = 'plain'): TextSegment => ({ text, kind });

export function line(role: LineRole, ...segments: (TextSegment | string)[]): TextLine {
    return {
        role,
        segments: mergeSegments(segments.map(s => typeof s === 'string' ? seg(s) : s).filter(s => s.text !== '')),
    };
}

/** Join adjacent segments of the same kind, so output and tests stay compact. */
function mergeSegments(segments: TextSegment[]): TextSegment[] {
    const merged: TextSegment[] = [];
    for (const segment of segments) {
        const last = merged[merged.length - 1];
        if (last && last.kind === segment.kind) merged[merged.length - 1] = { text: last.text + segment.text, kind: last.kind };
        else merged.push(segment);
    }
    return merged;
}

export function lineText(value: TextLine): string {
    return value.segments.map(s => s.text).join('');
}

/** Interface the layout uses to size text; implemented with canvas in the webview. */
export interface TextMeasurer {
    /** Advance width of a segment, in px. */
    width(text: string, role: LineRole, kind: SegmentKind): number;
    /** Line height for a role, in px. */
    lineHeight(role: LineRole): number;
}

export function lineWidth(measurer: TextMeasurer, value: TextLine): number {
    return value.segments.reduce((sum, s) => sum + measurer.width(s.text, value.role, s.kind), 0);
}

/**
 * Deterministic measurer for tests and headless rendering: a fixed advance per
 * character, wider for keyword segments (bold in the default themes).
 */
export class FixedWidthMeasurer implements TextMeasurer {
    constructor(private readonly fontSize = 12) {}

    width(text: string, role: LineRole, kind: SegmentKind): number {
        const factor = kind === 'kw' || role === 'frame-tab' ? 0.62 : 0.56;
        const size = role === 'edge-label' || role === 'end-label' || role === 'compartment-title' || role === 'frame-info'
            ? this.fontSize - 1 : this.fontSize;
        return Math.round(text.length * size * factor * 100) / 100;
    }

    lineHeight(role: LineRole): number {
        const size = role === 'edge-label' || role === 'end-label' || role === 'compartment-title' || role === 'frame-info'
            ? this.fontSize - 1 : this.fontSize;
        return Math.round(size * 1.35);
    }
}
