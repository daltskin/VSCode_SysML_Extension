/**
 * HTML of a document-style diagram webview. Shared by the VS Code panel and
 * the browser preview script, so both run exactly the same page.
 */

export interface WebviewHtmlOptions {
    readonly nonce: string;
    /** Webview resource origin, for fonts. */
    readonly cspSource: string;
    readonly elkScript: string;
    readonly rendererScript: string;
    /** Inline script run before the renderer (the browser preview's stand-in for the VS Code API). */
    readonly bootstrapScript?: string;
    /** Extra CSP sources for connect-src (the browser preview's API). */
    readonly connectSrc?: string;
    /** The codicon stylesheet, for the toolbar's icon buttons (the same icons as the other panels). */
    readonly codiconStylesheet?: string;
}

const icon = (name: string): string => `<span class="codicon codicon-${name}" aria-hidden="true"></span>`;

export function webviewHtml(options: WebviewHtmlOptions): string {
    const { nonce } = options;
    const connect = options.connectSrc ? ` connect-src ${options.connectSrc};` : '';
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}' ${options.cspSource}; script-src 'nonce-${nonce}'; img-src data: blob:; font-src ${options.cspSource};${connect}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>SysML Diagram</title>
${options.codiconStylesheet ? `<link rel="stylesheet" href="${options.codiconStylesheet}">\n` : ''}<style nonce="${nonce}">
html, body { height: 100%; margin: 0; padding: 0; overflow: hidden; }
body { display: flex; flex-direction: column; background: var(--vscode-editor-background, #ffffff); color: var(--vscode-foreground, #333333); font-family: var(--vscode-font-family, "Segoe UI", sans-serif); font-size: 12px; }
#toolbar { display: flex; gap: 2px; align-items: center; padding: 2px 8px; border-bottom: 1px solid var(--vscode-panel-border, #dddddd); flex-wrap: wrap; }
/* Icon buttons, as in the other SysML panels (media/ui/sysml-ui.css .ui-icon-button). */
#toolbar button { display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-width: 26px; height: 26px; padding: 0 5px; background: transparent; color: inherit; border: 1px solid transparent; border-radius: 2px; cursor: pointer; font: inherit; font-size: 11px; }
#toolbar button:hover:not(:disabled) { background: var(--vscode-toolbar-hoverBackground, rgba(0, 0, 0, 0.07)); }
#toolbar button:focus-visible, #toolbar select:focus-visible { outline: 1px solid var(--vscode-focusBorder, #0078d4); outline-offset: -1px; }
#toolbar .codicon { font-size: 16px; }
#toolbar button:disabled, #toolbar select:disabled { opacity: 0.4; cursor: default; }
#toolbar select { background: var(--vscode-dropdown-background, #ffffff); color: var(--vscode-dropdown-foreground, #333333); border: 1px solid var(--vscode-dropdown-border, #cccccc); border-radius: 2px; padding: 1px 4px; font-size: 11px; }
#live-badge { color: var(--vscode-charts-green, #388a34); font-size: 11px; font-weight: 600; margin-right: 2px; }
[hidden] { display: none !important; }
#toolbar .separator { width: 1px; align-self: stretch; margin: 0 4px; background: var(--vscode-panel-border, #dddddd); }
#status { margin-left: 8px; opacity: 0.8; }
#breadcrumb { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; padding: 2px 8px; min-height: 18px; border-bottom: 1px solid var(--vscode-panel-border, #dddddd); font-size: 11px; }
#breadcrumb:empty { display: none; }
#breadcrumb .crumb { background: none; border: none; padding: 1px 3px; color: var(--vscode-textLink-foreground, #0066bf); cursor: pointer; font: inherit; }
#breadcrumb .crumb:hover { text-decoration: underline; }
#breadcrumb .crumb-plain, #breadcrumb .crumb-current { color: inherit; cursor: default; text-decoration: none; }
#breadcrumb .crumb-current { font-weight: 600; }
#breadcrumb .crumb-sep { opacity: 0.6; }
#viewport { flex: 1; position: relative; overflow: hidden; cursor: default; background: var(--vscode-editorWidget-background, #eeeeee); }
#viewport.panning { cursor: grabbing; }
#stage { position: absolute; left: 0; top: 0; transform-origin: 0 0; user-select: none; -webkit-user-select: none; }
#stage svg { display: block; box-shadow: 0 1px 6px rgba(0, 0, 0, 0.18); }
#stage .sysml-node, #stage .sysml-port { cursor: pointer; }
#stage.movable .sysml-node[data-movable] { cursor: move; }
#stage .sysml-dragging { opacity: 0.85; }
#stage svg.sysml-drag-active .sysml-edge { opacity: 0.25; }
#stage .sysml-edge { cursor: pointer; }
#stage .sysml-edit-hit { fill: none; stroke: transparent; stroke-width: 10px; pointer-events: stroke; }
#stage.movable [data-label] { cursor: move; }
#stage.movable .sysml-port { cursor: move; }
#stage .sysml-edit-overlay { pointer-events: none; }
#stage .sysml-edit-outline { fill: none; stroke: var(--vscode-focusBorder, #0078d4); stroke-width: 1px; stroke-dasharray: 4 3; }
#stage .sysml-edit-handle, #stage .sysml-edit-grip { pointer-events: all; fill: #ffffff; stroke: var(--vscode-focusBorder, #0078d4); stroke-width: 1px; }
#stage .sysml-edit-handle--n, #stage .sysml-edit-handle--s { cursor: ns-resize; }
#stage .sysml-edit-handle--e, #stage .sysml-edit-handle--w { cursor: ew-resize; }
#stage .sysml-edit-handle--nw, #stage .sysml-edit-handle--se { cursor: nwse-resize; }
#stage .sysml-edit-handle--ne, #stage .sysml-edit-handle--sw { cursor: nesw-resize; }
#stage .sysml-edit-grip { fill: var(--vscode-focusBorder, #0078d4); }
#stage .sysml-edit-grip--horizontal { cursor: ns-resize; }
#stage .sysml-edit-grip--vertical { cursor: ew-resize; }
#stage .sysml-edit-route { fill: none; stroke: var(--vscode-focusBorder, #0078d4); stroke-width: 2px; opacity: 0.6; }
#stage .sysml-edit-route--preview { stroke-dasharray: 5 3; opacity: 1; }
#stage .sysml-edit-marquee { fill: rgba(0, 120, 212, 0.08); stroke: var(--vscode-focusBorder, #0078d4); stroke-width: 1px; stroke-dasharray: 3 2; }
#probe { position: absolute; width: 0; height: 0; overflow: hidden; visibility: hidden; }
</style>
<style nonce="${nonce}" data-sysml="base"></style>
<style nonce="${nonce}" data-sysml="theme"></style>
<style nonce="${nonce}" data-sysml="user"></style>
</head>
<body>
<div id="toolbar">
<span id="live-badge" hidden title="This diagram follows the cursor in the editor">&#9679; Live</span>
<button id="lock-live" hidden title="Keep this diagram: stop following the cursor (the next live diagram opens in a new tab)" aria-label="Lock">${icon('lock')}</button>
<button id="back" title="Back (Alt+←)" aria-label="Back" disabled>${icon('arrow-left')}</button>
<button id="forward" title="Forward (Alt+→)" aria-label="Forward" disabled>${icon('arrow-right')}</button>
<select id="view-kind" hidden title="Show this element's diagram as another kind (kept for the element)" aria-label="Kind of diagram"></select>
<select id="direction" title="Direction of the layout for this view, kept in its layout file. Default: the sysml.diagrams.layoutDirection setting" aria-label="Layout direction">
<option value="default">Default</option><option value="down">&#8595; Top to bottom</option><option value="right">&#8594; Left to right</option><option value="auto">Auto by kind</option>
</select>
<span class="separator"></span>
<button id="fit" title="Fit diagram to window (Ctrl+0)" aria-label="Fit diagram to window">${icon('screen-full')}</button>
<button id="actual" title="Zoom to 100%" aria-label="Zoom to 100%">${icon('screen-normal')}</button>
<button id="export-svg" title="Export as SVG with the current stylesheet" aria-label="Export as SVG">${icon('file-media')}SVG</button>
<button id="export-png" title="Export as PNG (2×)" aria-label="Export as PNG">${icon('device-camera')}PNG</button>
<span class="separator"></span>
<button id="undo-layout" title="Undo layout change (Ctrl+Z)" aria-label="Undo layout change" disabled>${icon('discard')}</button>
<button id="redo-layout" title="Redo layout change (Ctrl+Shift+Z)" aria-label="Redo layout change" disabled>${icon('redo')}</button>
<select id="arrange" title="Arrange the selected nodes (Shift+click or Shift+drag to select several)" disabled>
<option value="">Arrange…</option>
<optgroup label="Align"><option value="alignLeft">Align Left</option><option value="alignCenter">Align Centers</option><option value="alignRight">Align Right</option><option value="alignTop">Align Top</option><option value="alignMiddle">Align Middles</option><option value="alignBottom">Align Bottom</option></optgroup>
<optgroup label="Distribute"><option value="distributeHorizontally">Distribute Horizontally</option><option value="distributeVertically">Distribute Vertically</option></optgroup>
<optgroup label="Size"><option value="sameWidth">Same Width</option><option value="sameHeight">Same Height</option><option value="sameSize">Same Size</option></optgroup>
</select>
<button id="reset-layout" title="Reset layout: forget everything placed by hand in this view and lay it out again" aria-label="Reset layout" disabled>${icon('layout')}</button>
<button id="show-hidden" title="Show the elements hidden from this view again" aria-label="Show hidden elements" hidden>${icon('eye')}<span id="hidden-count"></span></button>
<span id="status"></span>
</div>
<div id="breadcrumb" aria-label="Owners of the element shown"></div>
<div id="viewport"><div id="stage"></div></div>
<svg id="probe" class="sysml-diagram" aria-hidden="true"></svg>
${options.bootstrapScript ? `<script nonce="${nonce}">${options.bootstrapScript}</script>\n` : ''}<script nonce="${nonce}" src="${options.elkScript}"></script>
<script nonce="${nonce}" src="${options.rendererScript}"></script>
</body>
</html>`;
}

export function createNonce(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let value = '';
    for (let i = 0; i < 32; i++) value += chars.charAt(Math.floor(Math.random() * chars.length));
    return value;
}
