/** Messages between the diagram panel (extension host) and its webview. */

import type { DiagramGraph } from './views/graph';

export interface DiagramSettings {
    readonly lineJumps: boolean;
}

export type HostMessage =
    /** Stylesheets to apply, in order: base, theme, user stylesheet. Sent before the first render. */
    | { readonly type: 'styles'; readonly css: readonly string[]; readonly themeClass: string }
    | { readonly type: 'render'; readonly graph: DiagramGraph; readonly settings: DiagramSettings; readonly preserveView: boolean }
    /** Select the first of these elements shown in the diagram (the editor's element, then its owners). */
    | { readonly type: 'reveal'; readonly elementIds: readonly string[] }
    /** Whether Back/Forward have somewhere to go. */
    | { readonly type: 'history'; readonly canGoBack: boolean; readonly canGoForward: boolean }
    | { readonly type: 'export'; readonly format: 'svg' | 'png' }
    | { readonly type: 'status'; readonly message: string };

export type WebviewMessage =
    | { readonly type: 'ready' }
    | { readonly type: 'openElement'; readonly elementId: string }
    /** Open the element's standard view (Table 34): in this panel, or a new one with Ctrl/Cmd. */
    | { readonly type: 'drillDown'; readonly elementId: string; readonly newTab?: boolean }
    | { readonly type: 'back' }
    | { readonly type: 'forward' }
    | { readonly type: 'exported'; readonly format: 'svg' | 'png'; readonly data: string }
    | { readonly type: 'rendered'; readonly nodes: number; readonly edges: number; readonly width: number; readonly height: number }
    | { readonly type: 'error'; readonly message: string };
