/**
 * An index over a `sysml/model` snapshot keyed by qualified name.
 *
 * The language server reports a containment tree of elements; this index gives
 * every element a stable, unique id (its qualified name), resolves the names in
 * typing, specialization, subsetting and redefinition, and computes inherited
 * features, so the view builders never have to match elements by simple name.
 *
 * Environment-neutral: no `vscode` import, so it runs in tests and webviews.
 */

import type { RangeDTO, RelationshipDTO, SysMLElementDTO, SysMLModelResult } from '../../providers/sysmlModelTypes';
import { bindingsInBody } from './sourceBindings';
import { metadataInBody, type SourceMetadata } from './sourceMetadata';

export type Direction = 'in' | 'out' | 'inout';

export interface ModelRef {
    /** The name as written in the model, e.g. "Part1" or "ScalarValues::Real". */
    readonly text: string;
    /** Id of the resolved element, when it is part of the snapshot. */
    readonly id?: string;
    /** How the relationship was written, e.g. ":>>" or "redefines", when the server reports it. */
    readonly notation?: string;
}

export interface ModelElement {
    /** Unique, stable id: the qualified name; anonymous elements get `<owner>::#<symbolId>`. */
    readonly id: string;
    readonly symbolId?: string;
    /** Element kind as the language server names it, lower case: "part def", "perform action", … */
    readonly kind: string;
    /** Effective name; empty for an anonymous element. */
    readonly name: string;
    /** False when the name comes from a naming feature, e.g. `perform action2;`. */
    readonly hasDeclaredName: boolean;
    /** Text to show for an anonymous element. */
    readonly displayName: string;
    readonly shortName?: string;
    readonly ownerId?: string;
    readonly childIds: readonly string[];
    readonly isDefinition: boolean;
    readonly isAbstract: boolean;
    readonly isVariation: boolean;
    /** Owned by a variation (SysML v2 7.6.5: every owned usage of a variation is a variant). */
    readonly isVariant: boolean;
    readonly isReference: boolean;
    readonly isDerived: boolean;
    readonly isConstant: boolean;
    readonly isOrdered: boolean;
    readonly isNonunique: boolean;
    readonly direction?: Direction;
    readonly multiplicity?: string;
    /** Feature value expression text after "=", e.g. "part2". */
    readonly value?: string;
    readonly types: readonly ModelRef[];
    readonly conjugated: boolean;
    readonly specializes: readonly ModelRef[];
    readonly subsets: readonly ModelRef[];
    readonly redefines: readonly ModelRef[];
    readonly references: readonly ModelRef[];
    /** Names of metadata annotations, e.g. ["Safety"] for `#Safety part …`. */
    readonly metadata: readonly string[];
    readonly range?: RangeDTO;
    /** Document the element is declared in, when known. */
    readonly uri?: string;
    /** Expose targets, filters and rendering of a view usage, as written. */
    readonly view?: { readonly exposes: readonly string[]; readonly filters: readonly string[]; readonly rendering?: string };
}

export interface FeatureEntry {
    readonly element: ModelElement;
    /** Shown with the `^` prefix (Table 4, "Inherited Usage"). */
    readonly inherited: boolean;
}

/** A connection-like relationship between two feature paths, e.g. `connect part2.p3 to part3.p4`. */
export interface ModelConnection {
    readonly kind: 'connection' | 'flow' | 'binding' | 'interface' | 'succession' | 'transition' | 'allocation';
    /** The connection usage element, when the server reports one. */
    readonly elementId?: string;
    /** The element whose features the paths are relative to. */
    readonly contextId: string;
    readonly name: string;
    readonly source: string;
    readonly target: string;
    readonly itemType?: string;
}

const NON_FEATURE_KINDS = new Set([
    'package', 'library package', 'import', 'alias', 'comment', 'doc', 'metadata', 'namespace',
    'dependency', 'expose',
]);

const FEATURE_RELATIONSHIPS = new Set(['typing', 'specializes', 'subsetting', 'redefinition', 'referenceSubsetting']);

export class ModelIndex {
    private readonly elements = new Map<string, ModelElement>();
    private readonly bySymbol = new Map<string, string>();
    private readonly rootIds: string[] = [];
    private readonly connectionList: ModelConnection[] = [];
    private readonly featureCache = new Map<string, readonly FeatureEntry[]>();
    private readonly flowEnds = new Map<string, { source: string; target: string; itemType?: string }>();
    private containmentOnly = false;
    private currentUri: string | undefined;
    private currentSnapshot = -1;
    private readonly snapshotOf = new Map<string, number>();
    private readonly texts: readonly (string | undefined)[];
    private readonly metadataCache = new Map<string, readonly SourceMetadata[]>();
    private readonly errorIds = new Set<string>();

    /**
     * @param model one snapshot, or one per document (merged; namespaces declared
     *              in several documents are combined)
     * @param uris  document URI of each snapshot, for navigation to the source
     * @param texts source text of each snapshot, for what the server does not
     *              report (binding connectors, see sourceBindings.ts)
     */
    constructor(
        model: SysMLModelResult | readonly SysMLModelResult[],
        uris: readonly (string | undefined)[] = [],
        texts: readonly (string | undefined)[] = [],
    ) {
        const snapshots = Array.isArray(model) ? model : [model as SysMLModelResult];
        this.texts = texts;
        const pending: { element: Mutable<ModelElement>; dto: SysMLElementDTO }[] = [];
        snapshots.forEach((snapshot, i) => {
            this.currentUri = uris[i];
            this.currentSnapshot = i;
            for (const dto of snapshot.elements ?? []) this.add(dto, undefined, false, pending);
        });
        this.currentUri = undefined;
        this.currentSnapshot = -1;
        // Two passes: containment-only name lookup first, then again with
        // inherited features for the references that are still unresolved.
        this.containmentOnly = true;
        for (const { element, dto } of pending) this.resolveRefs(element, dto);
        this.containmentOnly = false;
        this.featureCache.clear();
        for (const { element, dto } of pending) this.resolveRefs(element, dto);
        this.featureCache.clear();
        for (const snapshot of snapshots) {
            for (const relationship of snapshot.relationships ?? []) this.addConnection(relationship);
        }
        this.collectFlows();
        this.collectSourceBindings(texts);
        snapshots.forEach((snapshot, i) => this.collectErrors(snapshot, uris[i]));
    }

    /**
     * The innermost element declared at a position of a document, for
     * following the editor's cursor in a diagram.
     */
    elementAt(uri: string, position: { readonly line: number; readonly character: number }): ModelElement | undefined {
        let best: ModelElement | undefined;
        for (const element of this.elements.values()) {
            if (element.uri !== uri || !element.range || !contains(element.range, position)) continue;
            if (!best || (best.range && contains(best.range, element.range.start) && contains(best.range, element.range.end))) best = element;
        }
        return best;
    }

    /** Metadata usages with feature values on an element, read from its source (sourceMetadata.ts). */
    metadataValues(id: string): readonly SourceMetadata[] {
        const cached = this.metadataCache.get(id);
        if (cached) return cached;
        const element = this.elements.get(id);
        const text = element ? this.texts[this.snapshotOf.get(id) ?? -1] : undefined;
        let result: readonly SourceMetadata[] = [];
        if (element?.range && text && /[@]|\bmetadata\b/.test(text)) {
            const excluded = element.childIds.map(child => this.elements.get(child)?.range).filter(isDefined);
            result = metadataInBody(text, element.range, excluded);
        }
        this.metadataCache.set(id, result);
        return result;
    }

    /** The element has an error reported by the language server. */
    hasError(id: string | undefined): boolean {
        return id !== undefined && this.errorIds.has(id);
    }

    /** Top-level elements in model order. */
    get roots(): readonly ModelElement[] {
        return this.rootIds.map(id => this.require(id));
    }

    get(id: string | undefined): ModelElement | undefined {
        return id === undefined ? undefined : this.elements.get(id);
    }

    require(id: string): ModelElement {
        const element = this.elements.get(id);
        if (!element) throw new Error(`Unknown model element: ${id}`);
        return element;
    }

    bySymbolId(symbolId: string | undefined): ModelElement | undefined {
        return symbolId ? this.get(this.bySymbol.get(symbolId)) : undefined;
    }

    all(): IterableIterator<ModelElement> {
        return this.elements.values();
    }

    children(id: string): ModelElement[] {
        return this.require(id).childIds.map(child => this.require(child));
    }

    owner(element: ModelElement): ModelElement | undefined {
        return this.get(element.ownerId);
    }

    get connections(): readonly ModelConnection[] {
        return this.connectionList;
    }

    isFeature(element: ModelElement): boolean {
        return !element.isDefinition && !NON_FEATURE_KINDS.has(element.kind) && element.kind !== 'view';
    }

    /**
     * Features of a definition or usage: its owned features, then the features
     * inherited from its general types (specializations for a definition; types,
     * subsetted and redefined usages for a usage), excluding redefined ones.
     */
    features(id: string): readonly FeatureEntry[] {
        return this.computeFeatures(id, new Set());
    }

    /**
     * Resolve a name as written inside `fromId` (e.g. a type reference or the
     * first segment of a feature path): search the enclosing namespaces and the
     * features they inherit, innermost first, then the top level.
     */
    resolveName(text: string, fromId: string | undefined): ModelElement | undefined {
        const segments = splitQualified(text.replace(/^~/, ''));
        if (!segments.length) return undefined;
        let scope: ModelElement | undefined = fromId ? this.get(fromId) : undefined;
        let first: ModelElement | undefined;
        while (scope && !first) {
            first = this.memberNamed(scope.id, segments[0]);
            scope = this.owner(scope);
        }
        first ??= this.roots.find(root => root.name === segments[0] || root.shortName === segments[0]);
        let current = first;
        for (const segment of segments.slice(1)) {
            if (!current) return undefined;
            current = this.memberNamed(current.id, segment);
        }
        return current;
    }

    /**
     * Resolve a dotted feature path such as `part2.p3` relative to the element
     * `contextId`. Returns the chain of features, or undefined when any
     * segment does not resolve.
     */
    resolvePath(path: string, contextId: string): ModelElement[] | undefined {
        const segments = path.split('.').map(segment => segment.trim()).filter(Boolean);
        const chain: ModelElement[] = [];
        for (const [index, segment] of segments.entries()) {
            const previous = chain[chain.length - 1];
            const current = index === 0 || !previous
                ? this.memberNamed(contextId, segment) ?? this.resolveName(segment, contextId)
                : this.memberNamed(previous.id, segment);
            if (!current) return undefined;
            chain.push(current);
        }
        return chain.length ? chain : undefined;
    }

    /** The definitions a usage is typed by (resolved), following subsetting when untyped. */
    definitionsOf(element: ModelElement, seen = new Set<string>()): ModelElement[] {
        if (seen.has(element.id)) return [];
        seen.add(element.id);
        const direct = element.types.map(ref => this.get(ref.id)).filter(isDefined);
        if (direct.length) return direct;
        return [...element.subsets, ...element.redefines, ...element.references]
            .map(ref => this.get(ref.id)).filter(isDefined)
            .flatMap(general => this.definitionsOf(general, seen));
    }

    /** Owned or inherited member with the given name or short name. */
    private memberNamed(id: string, name: string): ModelElement | undefined {
        const element = this.get(id);
        if (!element) return undefined;
        const unquoted = unquote(name);
        const own = element.childIds.map(child => this.require(child))
            .find(child => child.name === unquoted || child.shortName === unquoted);
        if (own) return own;
        if (element.kind === 'package' || element.kind === 'library package' || this.containmentOnly) return undefined;
        return this.features(id).find(entry => entry.element.name === unquoted)?.element;
    }

    private computeFeatures(id: string, visiting: Set<string>): readonly FeatureEntry[] {
        const cached = this.featureCache.get(id);
        if (cached) return cached;
        const element = this.get(id);
        if (!element || visiting.has(id)) return [];
        visiting.add(id);
        const own = this.children(id).filter(child => this.isFeature(child));
        // Inherited features first, as the specification lists them (Table 4).
        const result: FeatureEntry[] = [];
        const hidden = new Set<string>();
        for (const feature of own) {
            for (const redefined of feature.redefines) {
                hidden.add(redefined.id ?? redefined.text);
                hidden.add(lastSegment(redefined.text));
            }
            hidden.add(feature.name);
        }
        const generals = element.isDefinition
            ? element.specializes
            : [...element.types, ...element.subsets, ...element.redefines, ...element.references];
        for (const general of generals) {
            const target = this.get(general.id);
            if (!target) continue;
            for (const entry of this.computeFeatures(target.id, visiting)) {
                const feature = entry.element;
                if (hidden.has(feature.id) || hidden.has(feature.name)) continue;
                hidden.add(feature.id);
                hidden.add(feature.name);
                result.push({ element: feature, inherited: true });
            }
        }
        result.push(...own.map(child => ({ element: child, inherited: false })));
        visiting.delete(id);
        this.featureCache.set(id, result);
        return result;
    }

    private add(
        dto: SysMLElementDTO, owner: Mutable<ModelElement> | undefined, ownerIsVariation: boolean,
        pending: { element: Mutable<ModelElement>; dto: SysMLElementDTO }[],
    ): void {
        const kind = dto.type.toLowerCase();
        const name = dto.name ?? '';
        const segment = name ? quoteIfNeeded(name) : `#${dto.symbolId ?? `${kind}${owner?.childIds.length ?? this.rootIds.length}`}`;
        const id = owner ? `${owner.id}::${segment}` : segment;
        const existing = this.elements.get(id) as Mutable<ModelElement> | undefined;
        if (existing) {
            // Same namespace declared again (e.g. a package split over files): merge children.
            for (const child of dto.children ?? []) this.add(child, existing, existing.isVariation, pending);
            return;
        }
        const attributes = dto.attributes ?? {};
        const modifier = String(attributes.modifier ?? '');
        const direction = String(attributes.direction ?? '');
        const element: Mutable<ModelElement> = {
            id,
            symbolId: dto.symbolId,
            kind,
            name,
            hasDeclaredName: dto.declaredName === undefined ? name !== '' : dto.declaredName !== null && dto.declaredName !== '',
            displayName: dto.displayName || name,
            shortName: dto.declaredShortName ?? dto.shortName ?? undefined,
            ownerId: owner?.id,
            childIds: [],
            isDefinition: /(^|\s)def$/.test(kind),
            isAbstract: modifier === 'abstract' || attributes.isAbstract === true,
            isVariation: modifier === 'variation' || attributes.isVariation === true,
            isVariant: ownerIsVariation,
            isReference: modifier === 'ref' || attributes.isReference === true,
            isDerived: attributes.derived === true || attributes.isDerived === true,
            isConstant: attributes.constant === true || attributes.isConstant === true,
            isOrdered: attributes.ordered === true,
            isNonunique: attributes.nonunique === true,
            direction: direction === 'in' || direction === 'out' || direction === 'inout' ? direction : undefined,
            multiplicity: attributes.multiplicity === undefined ? undefined : String(attributes.multiplicity),
            value: attributes.value === undefined ? undefined : String(attributes.value),
            types: [],
            conjugated: false,
            specializes: [],
            subsets: [],
            redefines: [],
            references: [],
            metadata: String(attributes.metadataAnnotations ?? '').split(',').map(s => s.trim()).filter(Boolean),
            range: dto.range,
            uri: this.currentUri,
            view: kind === 'view' || kind === 'view def' ? {
                exposes: splitList(attributes.exposeTargets),
                filters: splitList(attributes.viewFilters),
                rendering: attributes.viewRendering === undefined ? undefined : String(attributes.viewRendering),
            } : undefined,
        };
        this.elements.set(id, element);
        if (this.currentSnapshot >= 0) this.snapshotOf.set(id, this.currentSnapshot);
        if (dto.symbolId) this.bySymbol.set(dto.symbolId, id);
        if (owner) (owner.childIds as string[]).push(id);
        else this.rootIds.push(id);
        pending.push({ element, dto });
        if ((kind === 'flow' || kind === 'succession flow') && attributes.flowSource && attributes.flowTarget) {
            this.flowEnds.set(id, {
                source: String(attributes.flowSource), target: String(attributes.flowTarget),
                itemType: attributes.itemType === undefined ? undefined : String(attributes.itemType),
            });
        }
        for (const child of dto.children ?? []) this.add(child, element, element.isVariation, pending);
    }

    private resolveRefs(element: Mutable<ModelElement>, dto: SysMLElementDTO): void {
        const previous = (type: string): readonly ModelRef[] => type === 'typing' ? element.types
            : type === 'specializes' ? element.specializes : type === 'subsetting' ? element.subsets
                : type === 'redefinition' ? element.redefines : element.references;
        const refs = (type: string): ModelRef[] => (dto.relationships ?? [])
            .filter(relationship => relationship.type === type)
            .map((relationship, index) => previous(type)[index]?.id
                ? previous(type)[index]
                : this.toRef(relationship, element));
        const typings = refs('typing');
        element.conjugated ||= typings.some(ref => ref.text.startsWith('~'));
        element.types = typings.map(ref => ref.text.startsWith('~') ? { ...ref, text: ref.text.slice(1) } : ref);
        element.specializes = refs('specializes');
        element.subsets = refs('subsetting');
        element.redefines = refs('redefinition');
        element.references = refs('referenceSubsetting');
        // Older servers report a usage's type only as an attribute.
        if (!element.types.length && !element.isDefinition) {
            const written = String(dto.attributes?.portType ?? '');
            if (written && !(dto.relationships ?? []).some(r => FEATURE_RELATIONSHIPS.has(r.type))) {
                element.types = [this.toRef({ type: 'typing', target: written }, element)];
            }
        }
    }

    private toRef(relationship: Pick<RelationshipDTO, 'target' | 'targetId' | 'type'>, from: ModelElement): ModelRef {
        const text = relationship.target;
        const written = (relationship as { notation?: unknown }).notation;
        const notation = typeof written === 'string' && written ? written : undefined;
        const byId = relationship.targetId ? this.bySymbol.get(relationship.targetId) : undefined;
        // Resolve relative to the owner, so a feature does not find itself when
        // it redefines an inherited feature of the same name.
        const id = byId ?? this.resolveName(text, from.ownerId)?.id;
        return { text, ...(id ? { id } : {}), ...(notation ? { notation } : {}) };
    }

    private addConnection(relationship: RelationshipDTO): void {
        const kind = relationship.type === 'connection' ? 'connection'
            : relationship.type === 'binding' ? 'binding'
                : relationship.type === 'interface' ? 'interface'
                    : relationship.type === 'transition' ? 'transition'
                        : relationship.type === 'succession' ? 'succession'
                            : relationship.type === 'allocation' ? 'allocation'
                                : undefined;
        if (!kind || !relationship.source) return;
        const element = this.bySymbolId(relationship.symbolId) ?? this.bySymbolId(relationship.sourceId);
        const contextId = element?.ownerId ?? element?.id;
        if (!contextId) return;
        this.connectionList.push({
            kind, elementId: element?.id, contextId, name: relationship.name ?? element?.name ?? '',
            source: relationship.source, target: relationship.target,
        });
    }

    /**
     * `bind a = b;` statements, which the server does not report: read from
     * each element's body in the source text, unless already reported.
     */
    private collectSourceBindings(texts: readonly (string | undefined)[]): void {
        if (!texts.some(Boolean)) return;
        const reported = new Set(this.connectionList.filter(c => c.kind === 'binding').map(c => `${c.contextId}|${c.source}|${c.target}`));
        for (const element of this.elements.values()) {
            const text = texts[this.snapshotOf.get(element.id) ?? -1];
            if (!text || !element.range || !text.includes('bind') || element.kind === 'view') continue;
            const children = element.childIds.map(id => this.require(id));
            // A named binding may be reported as a child of kind `binding`: its statement stays in view.
            const excluded = children.filter(child => child.kind !== 'binding' && child.range).map(child => child.range as RangeDTO);
            for (const binding of bindingsInBody(text, element.range, excluded)) {
                if (reported.has(`${element.id}|${binding.source}|${binding.target}`)) continue;
                const owned = children.find(child => child.kind === 'binding' && child.range
                    && child.range.start.line <= binding.line && binding.line <= child.range.end.line);
                this.connectionList.push({
                    kind: 'binding', elementId: owned?.id, contextId: element.id,
                    name: binding.name ?? owned?.name ?? '', source: binding.source, target: binding.target,
                });
            }
        }
    }

    /** Errors are attached to the innermost element declared at their position. */
    private collectErrors(snapshot: SysMLModelResult, uri: string | undefined): void {
        if (!uri) return;
        for (const diagnostic of snapshot.diagnostics ?? []) {
            if (diagnostic.severity !== 'error') continue;
            const element = this.elementAt(uri, diagnostic.range.start);
            if (element) this.errorIds.add(element.id);
        }
    }

    /** Flow usages carry their ends as attributes rather than relationships. */
    private collectFlows(): void {
        for (const [id, ends] of this.flowEnds) {
            const element = this.require(id);
            if (!element.ownerId) continue;
            this.connectionList.push({
                kind: 'flow', elementId: id, contextId: element.ownerId,
                name: element.name, source: ends.source, target: ends.target, itemType: ends.itemType,
            });
        }
    }
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

function contains(range: RangeDTO, position: { readonly line: number; readonly character: number }): boolean {
    const after = position.line > range.start.line || (position.line === range.start.line && position.character >= range.start.character);
    const before = position.line < range.end.line || (position.line === range.end.line && position.character <= range.end.character);
    return after && before;
}

function isDefined<T>(value: T | undefined): value is T {
    return value !== undefined;
}

function splitList(value: unknown): string[] {
    return value === undefined ? [] : String(value).split(',').map(s => s.trim()).filter(Boolean);
}

/** Split `A::'b c'::C` into segments, keeping quoted names intact. */
export function splitQualified(text: string): string[] {
    const segments: string[] = [];
    let current = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === '\'') quoted = !quoted;
        if (!quoted && char === ':' && text[i + 1] === ':') {
            segments.push(current.trim());
            current = '';
            i++;
            continue;
        }
        current += char;
    }
    if (current.trim()) segments.push(current.trim());
    return segments.map(unquote);
}

export function lastSegment(text: string): string {
    const segments = splitQualified(text);
    return segments[segments.length - 1] ?? text;
}

function unquote(name: string): string {
    return name.length > 1 && name.startsWith('\'') && name.endsWith('\'') ? name.slice(1, -1) : name;
}

/** Names that are not basic identifiers are written in single quotes (KerML 8.2.2.1). */
export function quoteIfNeeded(name: string): string {
    return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `'${name.replace(/'/g, '\\\'')}'`;
}
