/**
 * Binding connectors read from the source text. sysml-v2-lsp 0.50.0 reports
 * no element or relationship for a SysML `bind a = b;` (7.13.3), so the
 * statements are found in the body of each element instead: the element's
 * range, less the ranges of its child elements (which own their own
 * statements), with comments blanked out.
 *
 * Remove once the language server reports binding connectors.
 */

import type { RangeDTO } from '../../providers/sysmlModelTypes';
import { blankedBody, lineOf, lineStarts, offsetOf } from './sourceText';

export interface SourceBinding {
    readonly name?: string;
    readonly source: string;
    readonly target: string;
    /** Where the statement starts, to match it to a reported binding element. */
    readonly line: number;
}

const BINDING = /\b(?:binding\b([^;{}=]*?))?\bbind\s+([^=;{}]+?)\s*=\s*([^;{}]+?)\s*;/g;

/**
 * The `bind` statements directly in the body of the element at `range`.
 * `excluded` are the ranges of its child elements.
 */
export function bindingsInBody(text: string, range: RangeDTO, excluded: readonly RangeDTO[]): SourceBinding[] {
    const starts = lineStarts(text);
    const begin = offsetOf(text, starts, range.start);
    const source = blankedBody(text, range, excluded);
    // Only statements inside the element's body, not in its declaration.
    const open = source.indexOf('{');
    if (open < 0) return [];
    const result: SourceBinding[] = [];
    BINDING.lastIndex = open;
    for (let match = BINDING.exec(source); match; match = BINDING.exec(source)) {
        const name = /([A-Za-z_][\w]*|'[^']*')/.exec(match[1] ?? '')?.[1];
        result.push({
            ...(name ? { name: name.replace(/^'|'$/g, '') } : {}),
            source: clean(match[2]),
            target: clean(match[3]),
            line: lineOf(starts, begin + match.index),
        });
    }
    return result;
}

function clean(path: string): string {
    return path.replace(/\s+/g, '');
}
