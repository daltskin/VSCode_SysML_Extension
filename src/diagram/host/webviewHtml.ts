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
}

export function webviewHtml(options: WebviewHtmlOptions): string {
    const { nonce } = options;
    const connect = options.connectSrc ? ` connect-src ${options.connectSrc};` : '';
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src data: blob:; font-src ${options.cspSource};${connect}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>SysML Diagram</title>
<style nonce="${nonce}">
html, body { height: 100%; margin: 0; padding: 0; overflow: hidden; }
body { display: flex; flex-direction: column; background: var(--vscode-editor-background, #ffffff); color: var(--vscode-foreground, #333333); font-family: var(--vscode-font-family, "Segoe UI", sans-serif); font-size: 12px; }
#toolbar { display: flex; gap: 4px; align-items: center; padding: 4px 8px; border-bottom: 1px solid var(--vscode-panel-border, #dddddd); }
#toolbar button { background: var(--vscode-button-secondaryBackground, #e5e5e5); color: var(--vscode-button-secondaryForeground, #333333); border: 1px solid var(--vscode-button-border, transparent); border-radius: 2px; padding: 2px 8px; cursor: pointer; font-size: 11px; }
#toolbar button:hover:not(:disabled) { background: var(--vscode-button-secondaryHoverBackground, #d5d5d5); }
#toolbar button:disabled { opacity: 0.4; cursor: default; }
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
#probe { position: absolute; width: 0; height: 0; overflow: hidden; visibility: hidden; }
</style>
<style nonce="${nonce}" data-sysml="base"></style>
<style nonce="${nonce}" data-sysml="theme"></style>
<style nonce="${nonce}" data-sysml="user"></style>
</head>
<body>
<div id="toolbar">
<span id="live-badge" hidden title="This diagram follows the cursor in the editor">&#9679; Live</span>
<button id="lock-live" hidden title="Keep this diagram: stop following the cursor (the next live diagram opens in a new tab)">Lock</button>
<button id="back" title="Back (Alt+←)" aria-label="Back" disabled>&#8592;</button>
<button id="forward" title="Forward (Alt+→)" aria-label="Forward" disabled>&#8594;</button>
<span class="separator"></span>
<button id="fit" title="Fit diagram to window (Ctrl+0)">Fit</button>
<button id="actual" title="Zoom to 100%">100%</button>
<button id="export-svg" title="Export as SVG with the current stylesheet">Export SVG</button>
<button id="export-png" title="Export as PNG (2×)">Export PNG</button>
<span class="separator"></span>
<button id="reset-layout" title="Forget the positions placed by hand and lay the view out again" disabled>Reset Layout</button>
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
