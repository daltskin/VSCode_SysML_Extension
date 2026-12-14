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
import { metadataUsagesOf, type MetadataUsage } from './metadataValues';

export type Direction = 'in' | 'out' | 'inout';

export interface ModelRef {
    /** The name as written in the model, e.g. "Part1" or "ScalarValues::Real". */
    readonly text: string;
    /** Id of the resolved element, when it is part of the snapshot. */
    readonly id?: string;
    /** How the relationship was written, e.g. ":>>" or "redefines", when the server reports it. */
    readonly notation?: string;
}

export interface StructuredAction {
    readonly ifCondition?: string;
    readonly whileCondition?: string;
    readonly untilCondition?: string;
    /** `i : Integer in 1..n` */
    readonly forIterator?: string;
    /** The then body of an if action, or the body of a loop. */
    readonly body?: readonly string[];
    readonly elseBody?: readonly string[];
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
    /** A connection, interface or allocation end (`end part e1 : P1;`, 7.13.2). */
    readonly isEnd: boolean;
    readonly isDerived: boolean;
    readonly isConstant: boolean;
    readonly isOrdered: boolean;
    readonly isNonunique: boolean;
    readonly direction?: Direction;
    /** For a state's `entry`, `do` or `exit` action: which (SysML 7.18.2). */
    readonly stateAction?: 'entry' | 'do' | 'exit';
    /** What a send or accept action declares after its keyword, as written: `x to server`, `r : Reply` (8.2.2.17.3). */
    readonly actionExpression?: string;
    /**
     * The textual parts of an if or loop action (8.2.2.17.3), as written: its
     * conditions, a for loop's iterator, and the statements of its then, else
     * or loop body, one per entry.
     */
    readonly structured?: StructuredAction;
    /** A state declared `parallel`: its substates run concurrently (SysML 7.18.2). */
    readonly isParallel: boolean;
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
    /**
     * A comment's, documentation's or textual representation's body, the elements a
     * comment is about (as written), its locale and a representation's language (7.4).
     */
    readonly annotation?: { readonly body: string; readonly about: readonly string[]; readonly locale?: string; readonly language?: string };
    /** A dependency's clients and suppliers, as written (7.3.3). */
    readonly dependency?: { readonly clients: readonly string[]; readonly suppliers: readonly string[] };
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
    readonly kind: 'connection' | 'flow' | 'binding' | 'interface' | 'succession' | 'transition' | 'entryTransition' | 'allocation';
    /** The connection usage element, when the server reports one. */
    readonly elementId?: string;
    /** The element whose features the paths are relative to. */
    readonly contextId: string;
    readonly name: string;
    readonly source: string;
    readonly target: string;
    readonly itemType?: string;
    /** Transition trigger, guard and effect; a succession's guard (as written). */
    readonly trigger?: string;
    readonly guard?: string;
    readonly effect?: string;
    /** A succession written `else x;` after a decision. */
    readonly isElse?: boolean;
    /** A flow written `message …` (8.2.3.16): drawn between lifelines in a sequence view. */
    readonly isMessage?: boolean;
    /**
     * An n-ary connection's ends (three or more), in order; `source` and
     * `target` are its first two. Drawn as a dot with a segment to each end
     * (8.2.3.13, `n-ary-connection`).
     */
    readonly ends?: readonly ConnectionEnd[];
    /** Multiplicities a binary connection's ends declare (`connect [1] a to [0..*] b`), as written. */
    readonly sourceMultiplicity?: string;
    readonly targetMultiplicity?: string;
}

/** An `import` of a namespace (7.5.3). */
export interface ModelImport {
    /** The importing namespace. */
    readonly ownerId: string;
    /** The imported element or namespace, as written, and its id when it is in the snapshot. */
    readonly target: ModelRef;
    readonly kind: 'membership' | 'membership-deep' | 'namespace-shallow' | 'namespace-deep';
    readonly visibility: 'public' | 'private' | 'protected';
}

export interface ConnectionEnd {
    /** Feature path of the end, relative to the connection's context. */
    readonly path: string;
    /** The end's own name, its role (`a1` in `connect (a1 ::> a, …)`). */
    readonly name?: string;
    readonly multiplicity?: string;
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
    private readonly importList: ModelImport[] = [];
    private readonly featureCache = new Map<string, readonly FeatureEntry[]>();
    private readonly flowEnds = new Map<string, { source: string; target: string; itemType?: string; isMessage?: boolean }>();
    private readonly naryEnds = new Map<string, ConnectionEnd[]>();
    /** `alias A for T;`: the target as written, by alias id. */
    private readonly aliasTargets = new Map<string, string>();
    /** The aliases of each element, by target id (Table 4 `definition-name-with-alias`). */
    private readonly aliasIds = new Map<string, string[]>();
    private containmentOnly = false;
    private currentUri: string | undefined;
    private readonly metadataUsages = new Map<string, readonly MetadataUsage[]>();
    private readonly errorIds = new Set<string>();
    /**
     * Every declaration of every element, with its document. An element declared
     * in more than one document (a package split over files, or the same file open
     * from two places) is one element with several declarations; `element.uri` and
     * `element.range` are only its first.
     */
    private readonly declarations: { readonly id: string; readonly uri: string; readonly range: RangeDTO }[] = [];

    /**
     * @param model one snapshot, or one per document (merged; namespaces declared
     *              in several documents are combined)
     * @param uris  document URI of each snapshot, for navigation to the source
     */
    constructor(
        model: SysMLModelResult | readonly SysMLModelResult[],
        uris: readonly (string | undefined)[] = [],
    ) {
        const snapshots = Array.isArray(model) ? model : [model as SysMLModelResult];
        const pending: { element: Mutable<ModelElement>; dto: SysMLElementDTO }[] = [];
        snapshots.forEach((snapshot, i) => {
            this.currentUri = uris[i];
            for (const dto of snapshot.elements ?? []) this.add(dto, undefined, false, pending);
        });
        this.currentUri = undefined;
        // Two passes: containment-only name lookup first, then again with
        // inherited features for the references that are still unresolved.
        this.containmentOnly = true;
        for (const { element, dto } of pending) this.resolveRefs(element, dto);
        this.containmentOnly = false;
        this.featureCache.clear();
        for (const { element, dto } of pending) this.resolveRefs(element, dto);
        this.featureCache.clear();
        for (const snapshot of snapshots) {
            for (const relationship of snapshot.relationships ?? []) {
                this.addConnection(relationship);
                this.addImport(relationship);
            }
        }
        this.collectFlows();
        this.collectNaryConnections();
        this.collectAliases();
        snapshots.forEach((snapshot, i) => this.collectErrors(snapshot, uris[i]));
    }

    /**
     * The innermost element declared at a position of a document, for
     * following the editor's cursor in a diagram.
     */
    elementAt(uri: string, position: { readonly line: number; readonly character: number }): ModelElement | undefined {
        let best: { readonly id: string; readonly range: RangeDTO } | undefined;
        for (const declaration of this.declarations) {
            if (declaration.uri !== uri || !contains(declaration.range, position)) continue;
            if (!best || (contains(best.range, declaration.range.start) && contains(best.range, declaration.range.end))) best = declaration;
        }
        return best && this.elements.get(best.id);
    }

    /** The element is declared in the document, possibly besides others (a namespace split over files). */
    isDeclaredIn(id: string, uri: string): boolean {
        return this.declarations.some(declaration => declaration.id === id && declaration.uri === uri);
    }

    private declare(id: string, range: RangeDTO | undefined): void {
        if (this.currentUri !== undefined && range) this.declarations.push({ id, uri: this.currentUri, range });
    }

    /** Metadata usages declared in an element's body, with their feature values (metadataValues.ts). */
    metadataValues(id: string): readonly MetadataUsage[] {
        return this.metadataUsages.get(id) ?? [];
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

    /** The aliases declared for an element (`alias A for T;`), in model order. */
    aliasesOf(id: string): ModelElement[] {
        return (this.aliasIds.get(id) ?? []).map(alias => this.elements.get(alias)).filter(isDefined);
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

    /** The `import`s of every namespace, in model order (7.5.3). */
    get imports(): readonly ModelImport[] {
        return this.importList;
    }

    /** The connection-like relationship a connection, interface or allocation usage declares. */
    connectionOf(elementId: string): ModelConnection | undefined {
        return this.connectionList.find(connection => connection.elementId === elementId);
    }

    isFeature(element: ModelElement): boolean {
        // A view usage is a feature too, listed in a "views" compartment (Table 24).
        return !element.isDefinition && !NON_FEATURE_KINDS.has(element.kind);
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
            this.declare(existing.id, dto.range);
            for (const child of dto.children ?? []) this.add(child, existing, existing.isVariation, pending);
            return;
        }
        const attributes = dto.attributes ?? {};
        const usages = metadataUsagesOf(dto);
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
            isEnd: modifier === 'end',
            annotation: attributes.body === undefined ? undefined : {
                body: String(attributes.body), about: splitList(attributes.about),
                ...(attributes.locale === undefined ? {} : { locale: String(attributes.locale) }),
                ...(attributes.language === undefined ? {} : { language: String(attributes.language) }),
            },
            dependency: attributes.clients === undefined ? undefined
                : { clients: splitList(attributes.clients), suppliers: splitList(attributes.suppliers) },
            isDerived: attributes.derived === true || attributes.isDerived === true,
            isConstant: attributes.constant === true || attributes.isConstant === true,
            isOrdered: attributes.ordered === true,
            isNonunique: attributes.nonunique === true,
            direction: direction === 'in' || direction === 'out' || direction === 'inout' ? direction : undefined,
            stateAction: attributes.stateAction === 'entry' || attributes.stateAction === 'do' || attributes.stateAction === 'exit'
                ? attributes.stateAction : undefined,
            isParallel: attributes.isParallel === true,
            actionExpression: attributes.actionExpression === undefined ? undefined : String(attributes.actionExpression),
            structured: structuredOf(attributes),
            multiplicity: attributes.multiplicity === undefined ? undefined : String(attributes.multiplicity),
            value: attributes.value === undefined ? undefined : String(attributes.value),
            types: [],
            conjugated: false,
            specializes: [],
            subsets: [],
            redefines: [],
            references: [],
            // Prefix `#M` annotations and metadata usages in the body alike: a filter `@M` matches either.
            metadata: [...new Set([
                ...String(attributes.metadataAnnotations ?? '').split(',').map(s => s.trim()).filter(Boolean),
                ...usages.map(usage => usage.definition),
            ])],
            range: dto.range,
            uri: this.currentUri,
            view: kind === 'view' || kind === 'view def' ? {
                exposes: splitList(attributes.exposeTargets),
                filters: splitList(attributes.viewFilters),
                rendering: attributes.viewRendering === undefined ? undefined : String(attributes.viewRendering),
            } : undefined,
        };
        this.elements.set(id, element);
        this.declare(id, dto.range);
        if (usages.length > 0) this.metadataUsages.set(id, usages);
        if (dto.symbolId) this.bySymbol.set(dto.symbolId, id);
        if (owner) (owner.childIds as string[]).push(id);
        else this.rootIds.push(id);
        pending.push({ element, dto });
        if ((kind === 'flow' || kind === 'succession flow') && attributes.flowSource && attributes.flowTarget) {
            this.flowEnds.set(id, {
                source: String(attributes.flowSource), target: String(attributes.flowTarget),
                itemType: attributes.itemType === undefined ? undefined : String(attributes.itemType),
                ...(attributes.isMessage === true || attributes.isMessage === 'true' ? { isMessage: true } : {}),
            });
        }
        // An n-ary connection has no connection relationship: its ends come with the element.
        if ((kind === 'connection' || kind === 'interface') && (dto.ends?.length ?? 0) > 2) {
            this.naryEnds.set(id, (dto.ends ?? []).map(end => ({
                path: end.path, ...(end.name ? { name: end.name } : {}), ...(end.multiplicity ? { multiplicity: end.multiplicity } : {}),
            })));
        }
        if (kind === 'alias' && attributes.aliasTarget !== undefined) this.aliasTargets.set(id, String(attributes.aliasTarget));
        for (const child of dto.children ?? []) this.add(child, element, element.isVariation, pending);
    }

    /** Aliases by the element they name, resolved where each alias is declared. */
    private collectAliases(): void {
        for (const [id, target] of this.aliasTargets) {
            const alias = this.require(id);
            const named = this.resolveName(target, alias.ownerId);
            if (named) this.aliasIds.set(named.id, [...this.aliasIds.get(named.id) ?? [], id]);
        }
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

    private addImport(relationship: RelationshipDTO): void {
        if (relationship.type !== 'import') return;
        const owner = this.bySymbolId(relationship.sourceId);
        const written = relationship as RelationshipDTO & { importKind?: string; visibility?: string };
        if (!owner || !relationship.target) return;
        const kind = written.importKind === 'membership-deep' || written.importKind === 'namespace-shallow'
            || written.importKind === 'namespace-deep' ? written.importKind : 'membership';
        const visibility = written.visibility === 'public' || written.visibility === 'protected' ? written.visibility : 'private';
        const id = this.resolveName(relationship.target, owner.ownerId)?.id;
        this.importList.push({ ownerId: owner.id, target: { text: relationship.target, ...(id ? { id } : {}) }, kind, visibility });
    }

    private addConnection(relationship: RelationshipDTO): void {
        const kind = relationship.type === 'connection' ? 'connection'
            : relationship.type === 'binding' ? 'binding'
                : relationship.type === 'interface' ? 'interface'
                    : relationship.type === 'transition' ? 'transition'
                        : relationship.type === 'succession' ? 'succession'
                            : relationship.type === 'allocation' ? 'allocation'
                                : relationship.type === 'entryTransition' ? 'entryTransition'
                                    : undefined;
        if (!kind || !relationship.source) return;
        const details = {
            ...(relationship.trigger ? { trigger: relationship.trigger } : {}),
            ...(relationship.guard ? { guard: relationship.guard } : {}),
            ...(relationship.effect ? { effect: relationship.effect } : {}),
            ...(relationship.isElse ? { isElse: true } : {}),
            ...(relationship.sourceMultiplicity ? { sourceMultiplicity: relationship.sourceMultiplicity } : {}),
            ...(relationship.targetMultiplicity ? { targetMultiplicity: relationship.targetMultiplicity } : {}),
        };
        if (kind === 'entryTransition') {
            // `entry; then s;` in a state's body: from the state's start to `s`, relative to the state.
            const state = this.bySymbolId(relationship.sourceId);
            if (state) this.connectionList.push({ kind, contextId: state.id, name: '', source: '', target: relationship.target, ...details });
            return;
        }
        const element = this.bySymbolId(relationship.symbolId) ?? this.bySymbolId(relationship.sourceId);
        // An interface usage's `connect` is reported as a connection (8.2.2.14).
        if (kind === 'connection' && element?.kind === 'interface') return this.addConnection({ ...relationship, type: 'interface' });
        // A succession flow is also reported as a succession; its flow ends draw it once.
        if (kind === 'succession' && element?.kind === 'succession flow' && this.flowEnds.has(element.id)) return;
        // A relationship with no element of its own (`bind a = b;`) belongs to the body declaring it.
        const contextId = element?.ownerId ?? element?.id ?? this.bySymbolId(relationship.ownerId)?.id;
        if (!contextId) return;
        this.connectionList.push({
            kind, elementId: element?.id, contextId, name: relationship.name ?? element?.name ?? '',
            source: relationship.source, target: relationship.target, ...details,
        });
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

    /** N-ary connections (three or more ends) from the ends reported with their elements. */
    private collectNaryConnections(): void {
        for (const [id, ends] of this.naryEnds) {
            const element = this.require(id);
            if (!element.ownerId) continue;
            this.connectionList.push({
                kind: element.kind === 'interface' ? 'interface' : 'connection', elementId: id, contextId: element.ownerId,
                name: element.name, source: ends[0].path, target: ends[1].path, ends,
            });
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
                ...(ends.isMessage ? { isMessage: true } : {}),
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

/** An if or loop action's conditions, iterator and bodies, from the language server's attributes. */
function structuredOf(attributes: Readonly<Record<string, unknown>>): StructuredAction | undefined {
    const text = (key: string): string | undefined => attributes[key] === undefined ? undefined : String(attributes[key]);
    const statements = (key: string): string[] | undefined => {
        const value = text(key);
        return value === undefined ? undefined : value.split('\n').filter(row => row.trim() !== '');
    };
    const structured: StructuredAction = {
        ifCondition: text('ifCondition'), whileCondition: text('whileCondition'), untilCondition: text('untilCondition'),
        forIterator: text('forIterator'), body: statements('body'), elseBody: statements('elseBody'),
    };
    return Object.values(structured).some(value => value !== undefined) ? structured : undefined;
}
