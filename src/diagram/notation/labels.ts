/**
 * Builds the text of name compartments, compartment rows, port labels and
 * edge labels from the model, following the textual notation as the
 * specification's representative-notation tables show it (Table 4, Table 9,
 * Table 10). Keywords inside rows are separate `kw` segments; themes bold them.
 */

import type { FeatureEntry, ModelElement, ModelIndex, ModelRef } from '../model/modelIndex';
import { lastSegment, quoteIfNeeded } from '../model/modelIndex';
import { line, seg, type TextLine, type TextSegment } from './text';

export interface LabelContext {
    readonly index: ModelIndex;
    /** Namespace the view is declared in; names outside it are shown qualified. */
    readonly viewNamespaceId?: string;
    /** Elements drawn as nodes in this view; their members need no qualification. */
    readonly shown?: ReadonlySet<string>;
    /** Namespaces whose members the view exposes (`expose X::*`); their members need no qualification either. */
    readonly exposedNamespaces?: ReadonlySet<string>;
}

/** «keyword» line of a name compartment (BNF *-name-compartment). */
export function keywordLine(element: ModelElement): TextLine {
    return line('keyword', `«${keywordOf(element)}»`);
}

/** Keyword text inside the guillemets, e.g. "abstract part def", "ref part", "variant part". */
export function keywordOf(element: ModelElement): string {
    if (element.isDefinition) {
        // DefinitionPrefix: BasicDefinitionPrefix = 'abstract' | 'variation'
        const prefix = element.isAbstract ? 'abstract ' : element.isVariation ? 'variation ' : '';
        return `${prefix}${element.kind}`;
    }
    return [...usagePrefix(element), element.isVariant ? 'variant' : '', ACTION_NODE_KEYWORDS[element.kind] ?? element.kind].filter(Boolean).join(' ');
}

/** Keywords of the action node name compartments (8.2.3.17): «assign», «if», «loop». */
const ACTION_NODE_KEYWORDS: Readonly<Record<string, string>> = {
    'assign action': 'assign', 'if action': 'if', 'while loop action': 'loop', 'for loop action': 'loop',
};

/** UsagePrefix keywords in textual order (8.2.2.6: direction, derived, abstract|variation, constant, ref). */
function usagePrefix(element: ModelElement, includeRef = true): string[] {
    return [
        element.direction ?? '',
        element.isDerived ? 'derived' : '',
        element.isAbstract ? 'abstract' : element.isVariation ? 'variation' : '',
        element.isConstant ? 'constant' : '',
        includeRef && element.isReference && !/^(ref|perform|exhibit)\b/.test(element.kind) ? 'ref' : '',
    ].filter(Boolean);
}

/** Full name compartment: keyword line, name line, detail lines. */
export function nameCompartment(element: ModelElement, context: LabelContext, options: { inherited?: boolean; keyword?: boolean } = {}): TextLine[] {
    const lines: TextLine[] = [];
    if (options.keyword !== false) lines.push(keywordLine(element));
    lines.push(...nameLines(element, context, options.inherited ?? false));
    return lines;
}

/**
 * Name line and detail lines (Table 4): a definition shows `<short> Name`; a
 * usage `^<short> name : Type [m]`, then `subsets x` / `redefines x = v`.
 */
export function nameLines(element: ModelElement, context: LabelContext, inherited = false): TextLine[] {
    if (element.actionExpression !== undefined) return actionNodeLines(element, context, inherited);
    const name: TextSegment[] = [];
    if (inherited) name.push(seg('^', 'prefix'));
    if (element.shortName) name.push(seg(`<${quoteIfNeeded(element.shortName)}> `, 'name'));
    name.push(seg(displayedName(element, context), 'name'));
    // A relationship drawn as an edge in this view is not repeated as text.
    const notDrawn = (ref: ModelRef): boolean => !ref.id || !context.shown?.has(ref.id);
    if (element.isDefinition) {
        // `PartDef1 :> PartDef0` (Table 4, Name Compartment - Definition).
        const generals = element.specializes.filter(notDrawn);
        if (generals.length) name.push(seg(` ${generals[0].notation ?? ':>'} `, 'kw'), seg(generals.map(g => g.text).join(', '), 'type'));
        return [line('name', ...name), ...aliasLines(element, context)];
    }

    name.push(...typePart(element));
    if (element.multiplicity) name.push(seg(` [${element.multiplicity}]`));
    const details: TextLine[] = [];
    for (const subset of element.subsets.filter(notDrawn)) details.push(line('detail', seg('subsets', 'kw'), ` ${subset.text}`));
    for (const reference of element.references.filter(notDrawn)) details.push(line('detail', seg('references', 'kw'), ` ${reference.text}`));
    for (const redefined of element.redefines.filter(notDrawn)) details.push(line('detail', seg('redefines', 'kw'), ` ${redefined.text}`));
    if (element.value !== undefined) {
        const target = details.length ? details : undefined;
        const valueSegments = [seg(' = ', 'kw'), seg(element.value, 'value')];
        if (target) {
            const last = target[target.length - 1];
            target[target.length - 1] = line(last.role, ...last.segments, ...valueSegments);
        } else {
            name.push(...valueSegments);
        }
    }
    return [line('name', ...name), ...details, ...aliasLines(element, context)];
}

/**
 * `«alias» P::Alias1, Q::Alias2` under the name (Table 4 `definition-name-with-alias`,
 * `usage-name-with-alias`): the aliases declared for the element, named as the view names them.
 */
function aliasLines(element: ModelElement, context: LabelContext): TextLine[] {
    const aliases = context.index.aliasesOf(element.id);
    if (!aliases.length) return [];
    return [line('detail', seg('«alias»', 'kw'), ` ${aliases.map(alias => displayedName(alias, context)).join(', ')}`)];
}

/**
 * A send or accept action's name, when it has one of its own, then what it
 * sends or accepts (8.2.3.17 send-/accept-action-expression): `x to server`,
 * `r : Reply`. An accept action named after its payload shows the payload only.
 */
function actionNodeLines(element: ModelElement, context: LabelContext, inherited: boolean): TextLine[] {
    const expression = element.actionExpression ?? '';
    const lines: TextLine[] = [];
    const namesPayload = element.name !== '' && new RegExp(`^${escapeRegExp(element.name)}\\b`).test(expression);
    if (element.name && !namesPayload) {
        lines.push(line('name', ...(inherited ? [seg('^', 'prefix')] : []), seg(displayedName(element, context), 'name')));
    }
    if (expression) lines.push(line('detail', ...(element.kind === 'assign action' ? codeSegments(expression) : actionExpressionSegments(expression))));
    return lines;
}

/** SysML keywords bolded in a statement of a textual action body (Table 15). */
const BODY_KEYWORDS = new Set([
    'accept', 'action', 'after', 'and', 'assign', 'at', 'decide', 'do', 'done', 'else', 'first', 'for', 'fork',
    'if', 'implies', 'in', 'join', 'loop', 'merge', 'new', 'not', 'or', 'perform', 'send', 'start', 'terminate',
    'then', 'to', 'until', 'via', 'when', 'while', 'xor',
]);

/** Text in the textual notation with its keywords in bold; quoted names and strings are left alone. */
export function codeSegments(text: string): TextSegment[] {
    return text.split(/('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|\b[A-Za-z_]\w*\b)/).filter(Boolean)
        .map(part => BODY_KEYWORDS.has(part) ? seg(part, 'kw') : seg(part));
}

/**
 * The statements of a textual action body (8.2.3.17 action-body-textual),
 * one row per line, nested blocks indented, keywords in bold.
 */
export function actionBodyRows(statements: readonly string[]): TextLine[] {
    const rows: TextLine[] = [];
    let depth = 0;
    for (const raw of statements.flatMap(statement => statement.split('\n'))) {
        const text = raw.trim().replace(/\s+/g, ' ');
        if (!text) continue;
        const indent = Math.max(0, depth - (text.startsWith('}') ? 1 : 0));
        rows.push(line('row', '\u2003'.repeat(indent), ...codeSegments(text)));
        depth = Math.max(0, depth + (text.match(/\{/g)?.length ?? 0) - (text.match(/\}/g)?.length ?? 0));
    }
    return rows;
}

/** An action expression with its keywords (`to`, `via`, `when`, `at`, `after`) in bold. */
export function actionExpressionSegments(expression: string): TextSegment[] {
    return expression.split(/\b(to|via|when|at|after)\b/).filter(Boolean)
        .map(part => /^(to|via|when|at|after)$/.test(part) ? seg(part, 'kw') : seg(part));
}

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The name as shown in a name compartment: qualified relative to the view namespace when needed (Table 4). */
export function displayedName(element: ModelElement, context: LabelContext): string {
    const own = element.name ? quoteIfNeeded(element.name) : element.displayName;
    const path: string[] = [own];
    let owner = context.index.owner(element);
    while (owner && owner.id !== context.viewNamespaceId && !context.shown?.has(owner.id) && !context.exposedNamespaces?.has(owner.id)) {
        if (!owner.name) break;
        path.unshift(quoteIfNeeded(owner.name));
        owner = context.index.owner(owner);
    }
    // Stop at the top level when the view namespace is not an ancestor: the full qualified name.
    return path.join('::');
}

function typePart(element: ModelElement): TextSegment[] {
    if (!element.types.length) return [];
    const types = element.types.map((ref, i) => `${i === 0 && element.conjugated ? '~' : ''}${ref.text}`).join(', ');
    return [seg(' : '), seg(types, 'type')];
}

/**
 * A row in a compartment (BNF *-compartment-element, Table 9 "Parts
 * Compartment"): `el-prefix? UsagePrefix name : Type [m] ordered nonunique
 * specializations = value`.
 */
export function featureRow(
    entry: FeatureEntry,
    options: { variantKeyword?: boolean; connection?: { readonly kind: string; readonly source: string; readonly target: string; readonly itemType?: string; readonly isMessage?: boolean } } = {},
): TextLine {
    const element = entry.element;
    // An end (ends-compartment-element, 8.2.3.13): `name : Type` or `name ::> feature`, without the end keyword.
    if (element.isEnd) {
        const segments: TextSegment[] = [seg(element.name ? quoteIfNeeded(element.name) : element.displayName, 'name'), ...typePart(element)];
        if (element.multiplicity) segments.push(seg(` [${element.multiplicity}]`));
        for (const ref of element.references) segments.push(seg(' '), seg(ref.notation ?? '::>', 'kw'), seg(` ${ref.text}`));
        return line('row', ...(entry.inherited ? [seg('^', 'prefix')] : []), ...segments);
    }
    // An anonymous allocation is listed by what it allocates (allocations-compartment-element).
    if (options.connection && !element.name && !element.types.length) {
        return line('row', ...(entry.inherited ? [seg('^', 'prefix')] : []), ...flowPrefix(element, options.connection.isMessage), ...connectionClause(options.connection, true));
    }
    const segments: TextSegment[] = [];
    if (entry.inherited) segments.push(seg('^', 'prefix'));
    else if (element.isDerived) segments.push(seg('/', 'prefix'));
    const prefix = usagePrefix(element).filter(keyword => keyword !== 'derived');
    for (const keyword of prefix) segments.push(seg(keyword, 'kw'), seg(' '));
    // Rows of a variants compartment do not repeat the keyword (Table 4).
    if (element.isVariant && options.variantKeyword !== false) segments.push(seg('variant', 'kw'), seg(' '));
    if (element.shortName) segments.push(seg(`<${quoteIfNeeded(element.shortName)}> `, 'name'));
    // `perform action2;` names the usage after the action it references: show it as written.
    const namedByReference = !element.hasDeclaredName && element.references.length === 1;
    segments.push(seg(namedByReference ? element.references[0].text
        : element.name ? quoteIfNeeded(element.name) : element.displayName, 'name'));
    segments.push(...typePart(element));
    if (element.multiplicity) segments.push(seg(` [${element.multiplicity}]`));
    if (element.isOrdered) segments.push(seg(' '), seg('ordered', 'kw'));
    if (element.isNonunique) segments.push(seg(' '), seg('nonunique', 'kw'));
    const specialization = (refs: readonly ModelRef[], word: string): void => {
        for (const ref of refs) segments.push(seg(' '), seg(ref.notation ?? word, 'kw'), seg(` ${ref.text}`));
    };
    specialization(element.subsets, 'subsets');
    if (!namedByReference) specialization(element.references, 'references');
    specialization(element.redefines, 'redefines');
    if (element.value !== undefined) segments.push(seg(' = ', 'kw'), seg(element.value, 'value'));
    // A connection, interface or allocation usage's declaration ends with what it connects
    // (InterfaceUsageDeclaration, AllocationUsageDeclaration).
    if (options.connection) segments.push(seg(' '), ...connectionClause(options.connection, false));
    return line('row', ...(options.connection ? flowPrefix(element, options.connection.isMessage) : []), ...segments);
}

/** `succession` or `message` before a flow row (flows-compartment-element, 8.2.3.16). */
function flowPrefix(element: ModelElement, isMessage = false): TextSegment[] {
    return element.kind === 'succession flow' ? [seg('succession', 'kw'), seg(' ')]
        : element.kind === 'message' || isMessage ? [seg('message', 'kw'), seg(' ')] : [];
}

/**
 * What a connection, interface, allocation or flow usage connects, as its declaration
 * ends: `connect a to b`, `allocate a to b`, `from a to b` (an anonymous flow: `a to b`).
 */
function connectionClause(
    connection: { readonly kind: string; readonly source: string; readonly target: string; readonly itemType?: string }, anonymous: boolean,
): TextSegment[] {
    if (connection.kind === 'flow') {
        return [...(connection.itemType && !anonymous ? [seg('of', 'kw'), seg(` ${connection.itemType} `)] : []),
            ...(anonymous ? [] : [seg('from', 'kw'), seg(' ')]), seg(`${connection.source} `), seg('to', 'kw'), seg(` ${connection.target}`)];
    }
    return [seg(connection.kind === 'allocation' ? 'allocate' : 'connect', 'kw'), seg(` ${connection.source} `), seg('to', 'kw'), seg(` ${connection.target}`)];
}

/** Label of a port or parameter on a boundary (BNF port-label: `name : Type`). */
export function portLabel(element: ModelElement, inherited = false): TextLine {
    const segments: TextSegment[] = [];
    if (inherited) segments.push(seg('^', 'prefix'));
    segments.push(seg(element.name ? quoteIfNeeded(element.name) : element.displayName, 'name'));
    segments.push(...typePart(element));
    if (element.multiplicity) segments.push(seg(` [${element.multiplicity}]`));
    return line('port-label', ...segments);
}

/** `«connection» name : Def` on a connection edge (BNF connection-label). */
export function connectionLabel(element: ModelElement | undefined, keyword?: string): TextLine | undefined {
    if (!element) return keyword ? line('edge-label', `«${keyword}»`) : undefined;
    const segments: TextSegment[] = [];
    if (keyword) segments.push(seg(`«${keyword}» `));
    if (element.name) segments.push(seg(quoteIfNeeded(element.name), 'name'));
    segments.push(...typePart(element));
    return segments.length ? line('edge-label', ...segments) : undefined;
}

/** Simple label text for an element in navigation UI (tree, tab titles). */
export function shortLabel(element: ModelElement): string {
    return element.name || element.displayName || lastSegment(element.id);
}
