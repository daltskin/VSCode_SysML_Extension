/**
 * Metadata values read from the source text. sysml-v2-lsp 0.50.0 reports the
 * names of an element's metadata usages (`metadataAnnotations`) but not the
 * values bound to their features, which the view frame's info compartment
 * shows (Table 25, note to "Nested View"):
 *
 *     view v : GeneralView {
 *         @ProjectInfo { projectName = "My Project XYZ"; author = "John Doe"; status = StatusKind::draft; }
 *     }
 *
 * Remove once the language server reports metadata feature values.
 */

import type { RangeDTO } from '../../providers/sysmlModelTypes';
import { blankedBody } from './sourceText';

export interface SourceMetadataValue {
    readonly feature: string;
    readonly value: string;
}

export interface SourceMetadata {
    /** Name of the metadata definition, last segment (`ProjectInfo`). */
    readonly definition: string;
    readonly values: readonly SourceMetadataValue[];
}

/** `@Def {`, `metadata Def {`, `metadata m : Def {`, optionally `about …`. */
const METADATA = /(?:@|\bmetadata\s+(?:(?:[A-Za-z_]\w*|'[^']*')\s*(?::|\bdefined\s+by\b)\s*)?)((?:[A-Za-z_]\w*|'[^']*')(?:\s*::\s*(?:[A-Za-z_]\w*|'[^']*'))*)\s*(?:\babout\b[^{;]*)?\{/g;

/** `name = value`, `:>> name = value`, `attribute redefines name = value`. */
const BINDING = /^\s*(?:attribute\s+)?(?::>>\s*|redefines\s+)?([A-Za-z_]\w*|'[^']*')\s*(?::\s*[^=]+?)?\s*=\s*([\s\S]+?)\s*$/;

/**
 * Metadata usages with feature values in the body of the element at `range`
 * (not in its child elements, whose ranges are `excluded`).
 */
export function metadataInBody(text: string, range: RangeDTO, excluded: readonly RangeDTO[]): SourceMetadata[] {
    // Comments blanked, strings kept: values are often string literals.
    const source = blankedBody(text, range, excluded, { strings: false });
    const open = source.indexOf('{');
    if (open < 0) return [];
    const result: SourceMetadata[] = [];
    METADATA.lastIndex = open + 1;
    for (let match = METADATA.exec(source); match; match = METADATA.exec(source)) {
        const bodyStart = match.index + match[0].length;
        const bodyEnd = closingBrace(source, bodyStart);
        if (bodyEnd < 0) break;
        const values = splitStatements(source.slice(bodyStart, bodyEnd)).flatMap(statement => {
            const binding = BINDING.exec(statement);
            return binding ? [{ feature: unquote(binding[1]), value: literal(binding[2]) }] : [];
        });
        const definition = unquote(match[1].split('::').pop()?.trim() ?? match[1]);
        result.push({ definition, values });
        METADATA.lastIndex = bodyEnd + 1;
    }
    return result;
}

/**
 * Label of a metadata feature in the info compartment, as in the figure:
 * `projectName` → Project, `modifiedAt` → Date, otherwise the name in words.
 */
export function metadataLabel(feature: string): string {
    const known: Record<string, string> = { projectName: 'Project', modifiedAt: 'Date', createdAt: 'Created' };
    if (known[feature]) return known[feature];
    const words = feature.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}

function closingBrace(source: string, from: number): number {
    let depth = 1;
    let inString = false;
    for (let i = from; i < source.length; i++) {
        const c = source[i];
        if (inString) {
            if (c === '\\') i++;
            else if (c === '"') inString = false;
        } else if (c === '"') inString = true;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) return i;
    }
    return -1;
}

function splitStatements(body: string): string[] {
    const statements: string[] = [];
    let current = '';
    let inString = false;
    for (let i = 0; i < body.length; i++) {
        const c = body[i];
        if (inString) {
            current += c;
            if (c === '\\' && i + 1 < body.length) current += body[++i];
            else if (c === '"') inString = false;
        } else if (c === '"') {
            inString = true;
            current += c;
        } else if (c === ';') {
            statements.push(current);
            current = '';
        } else current += c;
    }
    if (current.trim()) statements.push(current);
    return statements;
}

/** A value as shown: string literals unquoted, enumeration literals by name. */
function literal(value: string): string {
    const text = value.trim();
    const string = /^"((?:[^"\\]|\\.)*)"$/.exec(text);
    if (string) return string[1].replace(/\\(.)/g, '$1');
    if (/^[\w']+(\s*::\s*[\w']+)+$/.test(text)) return unquote(text.split('::').pop()?.trim() ?? text);
    return text.replace(/\s+/g, ' ');
}

function unquote(name: string): string {
    return name.replace(/^'(.*)'$/, '$1');
}
