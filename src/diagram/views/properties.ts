/**
 * The property sheet of one element for the SysML › Properties view: its
 * name compartment as a diagram node shows it, its relationships, the
 * compartments of its features (the same rows as on a diagram, Table 4 and
 * Table 9) and where a definition is used. Pure: the host renders it to HTML.
 */

import type { ModelElement, ModelIndex, ModelRef } from '../model/modelIndex';
import { lastSegment } from '../model/modelIndex';
import { notationOf } from '../notation/catalogue';
import { nodeProduction } from '../notation/classify';
import { nameCompartment } from '../notation/labels';
import { line, seg, type TextLine } from '../notation/text';
import { elementNode, semanticClasses } from './common';
import { drillTargets, usagesOf } from './decomposition';
import { automaticView, viewSpecOf } from './viewSpec';

export interface PropertyRow {
    /** Label column, e.g. "owner" or "specializes"; none for compartment rows. */
    readonly label?: string;
    readonly text: TextLine;
    /** Element a click on the row reveals. */
    readonly targetId?: string;
}

export interface PropertySection {
    readonly title: string;
    readonly rows: readonly PropertyRow[];
    /** Rows were left out (shown as "…"). */
    readonly truncated?: boolean;
}

export interface PropertySheet {
    readonly elementId: string;
    /** «keyword» and name lines, as in the element's name compartment. */
    readonly header: readonly TextLine[];
    /** Category of the header band (structure, behavior, state, port, …), as on a diagram. */
    readonly category: string;
    /** Semantic classes, as on a diagram node (`sysml-def`, `sysml-kind-part`, …). */
    readonly classes: readonly string[];
    /** Usage shapes have rounded corners, references dashed borders (Table 4). */
    readonly corner: 'square' | 'rounded';
    readonly dashed: boolean;
    readonly sections: readonly PropertySection[];
    /** The element's own diagram, the one its definition owns, and its source. */
    readonly diagramViewId?: string;
    readonly definitionViewId?: string;
    readonly source?: { readonly uri: string; readonly line: number };
    readonly hasErrors: boolean;
}

/** At most this many "used by" rows. */
const MAX_USAGES = 25;

export function propertySheet(index: ModelIndex, element: ModelElement): PropertySheet {
    const production = nodeProduction(element);
    const notation = notationOf(production);
    const node = notation.kind === 'node' ? notation : undefined;
    const context = { index, viewNamespaceId: element.ownerId };
    const sections: PropertySection[] = [];

    const general = generalRows(index, element);
    if (general.length) sections.push({ title: 'general', rows: general });
    const relationships = relationshipRows(index, element);
    if (relationships.length) sections.push({ title: 'relationships', rows: relationships });

    // Feature compartments exactly as the element's node on a diagram lists them.
    if (element.kind !== 'package' && element.kind !== 'library package') {
        const features = index.features(element.id);
        const graphNode = elementNode(index, element, context, { showInherited: true, maxRows: 0 });
        for (const compartment of graphNode.compartments) {
            sections.push({
                title: compartment.title,
                rows: compartment.rows.map(row => ({ text: row, targetId: featureTarget(features, row) })),
            });
        }
    } else {
        const members = index.children(element.id).filter(child => child.kind !== 'import' && child.kind !== 'comment' && child.kind !== 'doc');
        if (members.length) {
            sections.push({
                title: 'members',
                rows: members.map(member => ({
                    text: line('row', seg(nameText(member), 'name'), seg(`  ${member.kind}`, 'prefix')),
                    targetId: member.id,
                })),
            });
        }
    }

    if (element.isDefinition) {
        const usages = usagesOf(index, element);
        if (usages.length) {
            sections.push({
                title: 'used by',
                rows: usages.slice(0, MAX_USAGES).map(usage => {
                    const owner = index.owner(usage);
                    return {
                        text: line('row', seg(nameText(usage), 'name'), ...(owner ? [seg(` in ${nameText(owner)}`, 'prefix')] : [])),
                        targetId: usage.id,
                    };
                }),
                truncated: usages.length > MAX_USAGES,
            });
        }
    }

    const drill = element.kind === 'view' ? undefined : drillTargets(index, element);
    const own = element.kind === 'view' ? viewSpecOf(index, element) : drill?.usage ?? automaticView(index, element);
    return {
        elementId: element.id,
        header: nameCompartment(element, context),
        category: node?.category ?? 'other',
        classes: semanticClasses(element),
        corner: node?.corner ?? 'square',
        dashed: node?.dashed ?? false,
        sections,
        ...(own ? { diagramViewId: own.id } : {}),
        ...(drill?.definition ? { definitionViewId: drill.definition.id } : {}),
        ...(element.uri && element.range ? { source: { uri: element.uri, line: element.range.start.line } } : {}),
        hasErrors: index.hasError(element.id),
    };
}

function generalRows(index: ModelIndex, element: ModelElement): PropertyRow[] {
    const rows: PropertyRow[] = [];
    const add = (label: string, text: string, targetId?: string): void => {
        rows.push({ label, text: line('row', seg(text, targetId ? 'name' : 'plain')), ...(targetId ? { targetId } : {}) });
    };
    if (element.shortName) add('short name', `<${element.shortName}>`);
    add('qualified name', element.id.includes('#') ? element.displayName : element.id);
    const owner = index.owner(element);
    if (owner) add('owner', nameText(owner), owner.id);
    if (element.multiplicity) add('multiplicity', `[${element.multiplicity}]`);
    if (element.direction) add('direction', element.direction);
    if (element.value !== undefined) add('value', element.value);
    const flags = [
        element.isAbstract && 'abstract', element.isVariation && 'variation', element.isVariant && 'variant',
        element.isReference && 'ref', element.isDerived && 'derived', element.isConstant && 'constant',
        element.isOrdered && 'ordered', element.isNonunique && 'nonunique', element.isParallel && 'parallel',
        element.conjugated && 'conjugated', element.stateAction,
    ].filter((flag): flag is string => typeof flag === 'string');
    if (flags.length) rows.push({ label: 'modifiers', text: line('row', ...flags.flatMap((flag, i) => [...(i ? [seg(' ')] : []), seg(flag, 'kw')])) });
    if (element.metadata.length) add('metadata', element.metadata.map(name => `#${lastSegment(name)}`).join(' '));
    if (element.view) {
        for (const expose of element.view.exposes) rows.push({ label: 'expose', text: line('row', seg(expose)) });
        for (const filter of element.view.filters) rows.push({ label: 'filter', text: line('row', seg(filter)) });
        if (element.view.rendering) add('render', element.view.rendering);
    }
    return rows;
}

function relationshipRows(index: ModelIndex, element: ModelElement): PropertyRow[] {
    const rows: PropertyRow[] = [];
    const refs = (label: string, notation: string, list: readonly ModelRef[]): void => {
        for (const ref of list) {
            rows.push({
                label,
                text: line('row', seg(ref.notation ?? notation, 'kw'), seg(' '), seg(ref.text, ref.id ? 'type' : 'plain')),
                ...(ref.id && index.get(ref.id) ? { targetId: ref.id } : {}),
            });
        }
    };
    refs(element.isDefinition ? 'specializes' : 'typed by', element.isDefinition ? ':>' : ':', element.isDefinition ? element.specializes : element.types);
    if (!element.isDefinition) refs('specializes', ':>', element.specializes);
    refs('subsets', 'subsets', element.subsets);
    refs('redefines', 'redefines', element.redefines);
    refs('references', '::>', element.references);
    return rows;
}

/** The feature a compartment row shows, found by its name segment. */
function featureTarget(features: ReturnType<ModelIndex['features']>, row: TextLine): string | undefined {
    const name = row.segments.find(segment => segment.kind === 'name')?.text;
    if (!name) return undefined;
    const bare = name.replace(/^<[^>]*>\s*/, '').replace(/^'(.*)'$/, '$1');
    return features.find(entry => entry.element.name === bare || entry.element.displayName === bare)?.element.id;
}

function nameText(element: ModelElement): string {
    const type = element.types[0]?.text;
    const name = element.name || element.displayName || lastSegment(element.id);
    return type && !element.isDefinition ? `${name} : ${type}` : name;
}
