/**
 * Text edits and navigation for working with views, kept free of VS Code so
 * they can be tested in Node:
 *
 * - `newViewEdit`: the view usage "Create View" inserts for an element, e.g.
 *   `view 'Vehicle IBD' : InterconnectionView { expose Vehicle; }`, as the
 *   last member of the element's package.
 * - `NavigationHistory`: Back/Forward within a diagram panel.
 */

import type { ModelElement, ModelIndex } from '../model/modelIndex';
import { quoteIfNeeded } from '../model/modelIndex';
import { defaultViewKind, VIEW_KIND_TITLES, type ViewKind } from './viewSpec';

export interface TextInsertion {
    readonly line: number;
    readonly character: number;
    readonly text: string;
}

export interface NewViewOptions {
    readonly kind?: ViewKind;
    readonly name?: string;
    /** Text of a line of the element's document, for indentation. */
    readonly lineText: (line: number) => string;
    readonly eol?: string;
    readonly indentUnit?: string;
}

/** Kinds offered for an element: its standard view first (Table 34). */
export function viewKindsFor(element: ModelElement): ViewKind[] {
    const kinds: ViewKind[] = ['general', 'interconnection', 'actionFlow', 'stateTransition', 'sequence'];
    const preferred = defaultViewKind(element);
    return preferred ? [preferred, ...kinds.filter(kind => kind !== preferred)] : kinds;
}

export function defaultViewName(element: ModelElement, kind: ViewKind): string {
    const suffix: Record<ViewKind, string> = {
        general: 'Overview', interconnection: 'Interconnection', actionFlow: 'Action Flow', stateTransition: 'States', sequence: 'Sequence', other: 'View',
    };
    return `${element.name || element.displayName} ${suffix[kind]}`;
}

/**
 * The view usage for `element`, inserted after the last member of the
 * package it belongs to (or after the element itself, outside any package).
 */
export function newViewEdit(index: ModelIndex, element: ModelElement, options: NewViewOptions): TextInsertion | undefined {
    const kind = options.kind ?? defaultViewKind(element) ?? 'general';
    const name = options.name?.trim() || defaultViewName(element, kind);
    const eol = options.eol ?? '\n';
    const unit = options.indentUnit ?? '    ';
    const pkg = /package$/.test(element.kind) ? element : packageOf(index, element);
    const members = pkg ? index.children(pkg.id).filter(child => child.range && child.uri === element.uri) : [];
    const anchor = members.length
        ? members.reduce((last, member) => (member.range?.end.line ?? 0) >= (last.range?.end.line ?? 0) ? member : last)
        : topLevel(index, element);
    if (!anchor?.range) return undefined;
    const indent = /^\s*/.exec(options.lineText(anchor.range.start.line))?.[0] ?? '';
    // Inside the package, its members are named relative to it.
    const relative = pkg && anchor.ownerId === pkg.id && element.id.startsWith(`${pkg.id}::`)
        ? element.id.slice(pkg.id.length + 2) : element.id;
    const target = kind === 'general' && /package$/.test(element.kind) ? `${relative}::*` : relative;
    const text = [
        '', '',
        `${indent}view ${quoteIfNeeded(name)} : ${VIEW_KIND_TITLES[kind]} {`,
        `${indent}${unit}expose ${target};`,
        `${indent}}`,
    ].join(eol);
    return { line: anchor.range.end.line, character: anchor.range.end.character, text };
}

function packageOf(index: ModelIndex, element: ModelElement): ModelElement | undefined {
    for (let owner = index.owner(element); owner; owner = index.owner(owner)) {
        if (/package$/.test(owner.kind)) return owner;
    }
    return undefined;
}

function topLevel(index: ModelIndex, element: ModelElement): ModelElement {
    let top = element;
    for (let owner = index.owner(top); owner && owner.uri === element.uri; owner = index.owner(owner)) top = owner;
    return top;
}

/** Back/Forward over the views shown in one panel, as in a browser. */
export class NavigationHistory<T> {
    private readonly backStack: T[] = [];
    private readonly forwardStack: T[] = [];

    constructor(private currentEntry: T) {}

    get current(): T {
        return this.currentEntry;
    }

    get canGoBack(): boolean {
        return this.backStack.length > 0;
    }

    get canGoForward(): boolean {
        return this.forwardStack.length > 0;
    }

    /** Show a new entry; the forward entries are dropped. */
    navigate(entry: T): void {
        if (entry === this.currentEntry) return;
        this.backStack.push(this.currentEntry);
        this.forwardStack.length = 0;
        this.currentEntry = entry;
    }

    /** Show an entry with no history before or after it (the live diagram following the cursor). */
    reset(entry: T): void {
        this.backStack.length = 0;
        this.forwardStack.length = 0;
        this.currentEntry = entry;
    }

    back(): T | undefined {
        const entry = this.backStack.pop();
        if (entry === undefined) return undefined;
        this.forwardStack.push(this.currentEntry);
        this.currentEntry = entry;
        return entry;
    }

    forward(): T | undefined {
        const entry = this.forwardStack.pop();
        if (entry === undefined) return undefined;
        this.backStack.push(this.currentEntry);
        this.currentEntry = entry;
        return entry;
    }
}
