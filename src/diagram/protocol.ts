/** Messages between the diagram panel (extension host) and its webview. */

import type { ViewPositions } from './layout/positions';
import type { DiagramGraph } from './views/graph';

export interface DiagramSettings {
    readonly lineJumps: boolean;
    /** Grid that dragged nodes snap to, in px; 0 for none. */
    readonly snapGrid: number;
}

export type HostMessage =
    /** Stylesheets to apply, in order: base, theme, user stylesheet. Sent before the first render. */
    | { readonly type: 'styles'; readonly css: readonly string[]; readonly themeClass: string }
    | {
        readonly type: 'render'; readonly graph: DiagramGraph; readonly settings: DiagramSettings; readonly preserveView: boolean;
        /** Positions placed by hand, from the view's layout file. */
        readonly positions?: ViewPositions;
        /** Whether positions can be saved (the view has a layout file it can be written to). */
        readonly movable: boolean;
    }
    /** Select the first of these elements shown in the diagram (the editor's element, then its owners). */
    | { readonly type: 'reveal'; readonly elementIds: readonly string[] }
    /** Whether Back/Forward have somewhere to go. */
    | { readonly type: 'history'; readonly canGoBack: boolean; readonly canGoForward: boolean }
    /** Owners of the view's element, outermost first, each with its standard view if it has one. */
    | { readonly type: 'breadcrumb'; readonly crumbs: readonly { readonly label: string; readonly viewId?: string }[] }
    /** Whether this panel is the live diagram, which follows the editor's cursor. */
    | { readonly type: 'live'; readonly live: boolean }
    | { readonly type: 'export'; readonly format: 'svg' | 'png' }
    | { readonly type: 'status'; readonly message: string };

export type WebviewMessage =
    | { readonly type: 'ready' }
    | { readonly type: 'openElement'; readonly elementId: string }
    /** Open the element's standard view (Table 34): in this panel, or a new one with Ctrl/Cmd. */
    | { readonly type: 'drillDown'; readonly elementId: string; readonly newTab?: boolean }
    /** Open a view: a breadcrumb was clicked. */
    | { readonly type: 'openView'; readonly viewId: string; readonly newTab?: boolean }
    /** Keep the live diagram's view: it stops following the cursor. */
    | { readonly type: 'lockLive' }
    | { readonly type: 'back' }
    | { readonly type: 'forward' }
    | { readonly type: 'exported'; readonly format: 'svg' | 'png'; readonly data: string }
    | { readonly type: 'rendered'; readonly nodes: number; readonly edges: number; readonly width: number; readonly height: number }
    | { readonly type: 'error'; readonly message: string }
    /** A node was dragged: the positions of every node of the view, to save. */
    | { readonly type: 'savePositions'; readonly positions: ViewPositions }
    /** Forget the positions of the whole view, or of one node. */
    | { readonly type: 'resetLayout'; readonly nodeId?: string };
