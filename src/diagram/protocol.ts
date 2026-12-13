/** Messages between the diagram panel (extension host) and its webview. */

import type { DiagramGraph } from './views/graph';

export interface DiagramSettings {
    readonly lineJumps: boolean;
}

export type HostMessage =
    /** Stylesheets to apply, in order: base, theme, user stylesheet. Sent before the first render. */
    | { readonly type: 'styles'; readonly css: readonly string[]; readonly themeClass: string }
    | { readonly type: 'render'; readonly graph: DiagramGraph; readonly settings: DiagramSettings; readonly preserveView: boolean }
    | { readonly type: 'reveal'; readonly elementId: string }
    | { readonly type: 'export'; readonly format: 'svg' | 'png' }
    | { readonly type: 'status'; readonly message: string };

export type WebviewMessage =
    | { readonly type: 'ready' }
    | { readonly type: 'openElement'; readonly elementId: string }
    | { readonly type: 'drillDown'; readonly elementId: string }
    | { readonly type: 'exported'; readonly format: 'svg' | 'png'; readonly data: string }
    | { readonly type: 'rendered'; readonly nodes: number; readonly edges: number; readonly width: number; readonly height: number }
    | { readonly type: 'error'; readonly message: string };
