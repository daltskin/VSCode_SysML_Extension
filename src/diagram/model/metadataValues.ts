/**
 * Metadata usages declared in an element's body, with the values their bodies
 * give, as the language server reports them (`SysMLElementDTO.metadata`; the
 * fork anwestm/sysml-v2-lsp). The view frame's info compartment shows them
 * (Table 25, note to "Nested View"):
 *
 *     view v : GeneralView {
 *         @ProjectInfo { projectName = "My Project XYZ"; author = "John Doe"; status = StatusKind::draft; }
 *     }
 */

import type { SysMLElementDTO } from '../../providers/sysmlModelTypes';

export interface MetadataValue {
    readonly feature: string;
    readonly value: string;
}

export interface MetadataUsage {
    /** Name of the metadata definition, last segment (`ProjectInfo`). */
    readonly definition: string;
    /** Feature values, as shown: string literals unquoted, enumeration literals by name. */
    readonly values: readonly MetadataValue[];
}

/** The metadata usages an element's body declares, values as shown. */
export function metadataUsagesOf(dto: SysMLElementDTO): MetadataUsage[] {
    return (dto.metadata ?? []).map(usage => ({
        definition: unquote(lastSegment(usage.definition)),
        values: usage.values.map(({ feature, value }) => ({ feature: unquote(lastSegment(feature)), value: literal(value) })),
    }));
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

/** A value as shown: string literals unquoted, enumeration literals by name. */
export function literal(value: string): string {
    const text = value.trim();
    const string = /^"((?:[^"\\]|\\.)*)"$/.exec(text);
    if (string) return string[1].replace(/\\(.)/g, '$1');
    if (/^[\w']+(\s*::\s*[\w']+)+$/.test(text)) return unquote(lastSegment(text));
    return text.replace(/\s+/g, ' ');
}

function lastSegment(name: string): string {
    return name.split('::').pop()?.trim() ?? name;
}

function unquote(name: string): string {
    return name.replace(/^'(.*)'$/, '$1');
}
