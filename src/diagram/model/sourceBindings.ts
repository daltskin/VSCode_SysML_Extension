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
    const offset = (position: RangeDTO['start']): number =>
        Math.min(text.length, (starts[position.line] ?? text.length) + position.character);
    const begin = offset(range.start);
    const end = offset(range.end);
    const body = text.slice(begin, end).split('');
    const blank = (from: number, to: number): void => {
        for (let i = Math.max(0, from); i < Math.min(body.length, to); i++) if (body[i] !== '\n' && body[i] !== '\r') body[i] = ' ';
    };
    for (const child of excluded) blank(offset(child.start) - begin, offset(child.end) - begin);
    let source = body.join('');
    source = source.replace(/\/\*[\s\S]*?\*\//g, comment => comment.replace(/[^\r\n]/g, ' '))
        .replace(/\/\/[^\r\n]*/g, comment => ' '.repeat(comment.length))
        .replace(/"(?:[^"\\]|\\.)*"/g, literal => ' '.repeat(literal.length));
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

function lineStarts(text: string): number[] {
    const starts = [0];
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
    return starts;
}

function lineOf(starts: readonly number[], offset: number): number {
    let line = 0;
    while (line + 1 < starts.length && starts[line + 1] <= offset) line++;
    return line;
}
