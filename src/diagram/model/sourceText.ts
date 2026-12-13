/**
 * Helpers for reading what the language server does not report from the
 * source text of an element's body (see sourceBindings.ts, sourceMetadata.ts).
 */

import type { RangeDTO } from '../../providers/sysmlModelTypes';

export function lineStarts(text: string): number[] {
    const starts = [0];
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
    return starts;
}

export function offsetOf(text: string, starts: readonly number[], position: RangeDTO['start']): number {
    return Math.min(text.length, (starts[position.line] ?? text.length) + position.character);
}

export function lineOf(starts: readonly number[], offset: number): number {
    let line = 0;
    while (line + 1 < starts.length && starts[line + 1] <= offset) line++;
    return line;
}

/**
 * The text of the element at `range`, offsets kept, with the ranges of its
 * child elements and comments (and string literals, unless `strings` is
 * false) blanked out.
 */
export function blankedBody(
    text: string, range: RangeDTO, excluded: readonly RangeDTO[], options: { strings?: boolean } = {},
): string {
    const starts = lineStarts(text);
    const begin = offsetOf(text, starts, range.start);
    const end = offsetOf(text, starts, range.end);
    const body = text.slice(begin, end).split('');
    const blank = (from: number, to: number): void => {
        for (let i = Math.max(0, from); i < Math.min(body.length, to); i++) if (body[i] !== '\n' && body[i] !== '\r') body[i] = ' ';
    };
    for (const child of excluded) blank(offsetOf(text, starts, child.start) - begin, offsetOf(text, starts, child.end) - begin);
    let source = body.join('');
    // Comments, then strings; a string may hold `//` and a comment may hold `"`.
    source = source.replace(/"(?:[^"\\\r\n]|\\.)*"|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, token =>
        token.startsWith('"') && options.strings === false ? token : token.replace(/[^\r\n]/g, ' '));
    return source;
}
