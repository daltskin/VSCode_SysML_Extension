#!/usr/bin/env node
'use strict';
/**
 * Browser preview of the document-style diagrams, for reviewing notation and
 * layout without starting VS Code. It runs the language server on a folder of
 * SysML files and serves the same webview page the extension uses.
 *
 * Usage:
 *   npm run compile
 *   node scripts/diagram-preview.cjs [folder] [--port 47820] [--theme document|omg-spec|dark] [--css file.css]
 *
 * Then open http://127.0.0.1:47820/. Files are re-read on every diagram load,
 * so edit, save and reload the page.
 */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { startLspSession } = require('./lib/lspSession.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'out', 'diagram');
const MEDIA = path.join(ROOT, 'media');

function parseArgs(argv) {
    const options = { folder: path.join(ROOT, 'samples'), port: 47820, theme: 'document', css: undefined };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--port') options.port = Number(argv[++i]);
        else if (arg === '--theme') options.theme = argv[++i];
        else if (arg === '--css') options.css = path.resolve(argv[++i]);
        else options.folder = path.resolve(arg);
    }
    return options;
}

function findModelFiles(folder) {
    const files = [];
    const visit = dir => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) visit(full);
            else if (/\.(sysml|kerml)$/i.test(entry.name)) files.push(full);
        }
    };
    if (fs.statSync(folder).isFile()) return [folder];
    visit(folder);
    return files.sort();
}

function requireOut(file) {
    const full = path.join(OUT, file);
    if (!fs.existsSync(full)) {
        console.error(`Missing ${path.relative(ROOT, full)}: run "npm run compile" first.`);
        process.exit(1);
    }
    return require(full);
}

const { ModelIndex } = requireOut('model/modelIndex.js');
const { declaredViews, automaticViews, availableViewKinds, automaticViewElementId, defaultViewKind, parseViewId, VIEW_KIND_TITLES } = requireOut('views/viewSpec.js');
const { breadcrumb, drillTargets } = requireOut('views/decomposition.js');
const { buildDiagramGraph } = requireOut('pipeline.js');
const { webviewHtml } = requireOut('host/webviewHtml.js');
const { parseLayoutFile, serializeLayoutFile, withViewPositions, withoutNode, withHidden, LAYOUT_FILE_SUFFIX } = requireOut('layout/positions.js');
/** Undo and redo of layout edits per view, as the panel keeps them. */
const layoutHistories = new Map();

const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.map': 'application/json' };

async function main() {
    const options = parseArgs(process.argv.slice(2));
    const files = findModelFiles(options.folder);
    if (!files.length) throw new Error(`No .sysml/.kerml files in ${options.folder}`);
    const workspace = fs.statSync(options.folder).isFile() ? path.dirname(options.folder) : options.folder;
    const session = await startLspSession(workspace);

    async function loadIndex() {
        const models = [];
        for (const file of files) models.push(await session.model(file, ['elements', 'relationships', 'diagnostics']));
        return new ModelIndex(models, files.map(file => file), files.map(file => fs.readFileSync(file, 'utf8')));
    }

    /** The layout file beside the file that declares the view (layout/positions.ts). */
    function layoutFileFor(index, viewId) {
        const auto = /^auto:[A-Za-z]+:(.*)$/.exec(viewId);
        const element = index.get(auto ? auto[1] : viewId);
        return element && element.uri ? `${element.uri.replace(/^file:\/\//, '')}${LAYOUT_FILE_SUFFIX}` : undefined;
    }

    function readLayout(file) {
        return fs.existsSync(file) ? parseLayoutFile(fs.readFileSync(file, 'utf8')) : parseLayoutFile('{}');
    }

    function styles(theme) {
        const read = file => fs.readFileSync(file, 'utf8');
        const themes = path.join(MEDIA, 'diagram-v2', 'themes');
        const name = ['document', 'omg-spec', 'dark'].includes(theme) ? theme : 'document';
        return {
            css: [read(path.join(themes, 'base.css')), read(path.join(themes, `${name}.css`)), options.css ? read(options.css) : ''],
            themeClass: `sysml-theme-${name}`,
        };
    }

    function listViews(index) {
        const views = declaredViews(index).map(view => ({ view, group: 'Views in the model' }));
        const visit = (element, depth) => {
            if (depth > 2) return;
            for (const view of automaticViews(index, element)) views.push({ view, group: 'Automatic views' });
            for (const child of index.children(element.id)) {
                if (child.kind === 'package' || child.isDefinition) visit(child, depth + 1);
            }
        };
        for (const root of index.roots) visit(root, 0);
        return views;
    }

    const server = http.createServer(async (request, response) => {
        try {
            const url = new URL(request.url, `http://${request.headers.host}`);
            const theme = url.searchParams.get('theme') || options.theme;
            if (url.pathname === '/') {
                const index = await loadIndex();
                let group = '';
                const items = listViews(index).map(({ view, group: g }) => {
                    const heading = g !== group ? `<h3>${g}</h3>` : '';
                    group = g;
                    const href = `/view?id=${encodeURIComponent(view.id)}&theme=${encodeURIComponent(theme)}`;
                    return `${heading}<div><a href="${href}">${escapeHtml(view.name)}</a> <small>${VIEW_KIND_TITLES[view.kind]} · ${escapeHtml(view.exposes.map(e => e.text).join(', '))}</small></div>`;
                }).join('\n');
                send(response, 200, 'text/html', `<!doctype html><meta charset="utf-8"><title>SysML diagram preview</title>
<body style="font:13px Segoe UI, sans-serif; margin: 24px"><h2>SysML diagram preview</h2>
<p>${files.length} file(s) in ${escapeHtml(options.folder)} · theme: ${['document', 'omg-spec', 'dark'].map(t => t === theme ? `<b>${t}</b>` : `<a href="/?theme=${t}">${t}</a>`).join(' | ')}</p>${items}</body>`);
                return;
            }
            if (url.pathname === '/view') {
                const id = url.searchParams.get('id') || '';
                const nonce = crypto.randomBytes(16).toString('hex');
                const bootstrap = `(() => {
  const params = new URLSearchParams(location.search);
  const api = { postMessage(message) {
    if (message.type === 'ready') {
      fetch('/api/diagram?' + params.toString()).then(r => r.json()).then(data => {
        if (data.error) { document.getElementById('status').textContent = data.error; return; }
        window.postMessage({ type: 'styles', css: data.styles.css, themeClass: data.styles.themeClass }, '*');
        window.postMessage({ type: 'render', graph: data.graph, positions: data.positions, movable: !!data.layoutFile,
          settings: { lineJumps: params.get('lineJumps') !== 'false', snapGrid: 10 }, preserveView: !!api.rendered }, '*');
        api.rendered = true;
        document.title = data.title;
        window.postMessage({ type: 'history', canGoBack: history.length > 1, canGoForward: true }, '*');
        window.postMessage({ type: 'breadcrumb', crumbs: data.crumbs }, '*');
        window.postMessage(data.viewKinds, '*');
        api.elementId = data.elementId;
      });
    } else if (message.type === 'showAs') {
      const next = new URLSearchParams(params); next.set('id', 'auto:' + message.kind + ':' + api.elementId);
      location.href = '/view?' + next.toString();
    } else if (message.type === 'openView') {
      const next = new URLSearchParams(params); next.set('id', message.viewId);
      const href = '/view?' + next.toString();
      if (message.newTab) window.open(href, '_blank'); else location.href = href;
    } else if (message.type === 'drillDown') {
      fetch('/api/drill?element=' + encodeURIComponent(message.elementId)).then(r => r.json()).then(data => {
        if (!data.viewId || data.viewId === params.get('id')) return;
        const next = new URLSearchParams(params); next.set('id', data.viewId);
        const href = '/view?' + next.toString();
        if (message.newTab) window.open(href, '_blank'); else location.href = href;
      });
    } else if (message.type === 'back') {
      history.back();
    } else if (message.type === 'forward') {
      history.forward();
    } else if (['savePositions', 'resetLayout', 'undoLayout', 'redoLayout', 'showHidden'].includes(message.type)) {
      // The extension's layout store and undo history (host/diagramPanel.ts), kept by this server.
      fetch('/api/positions?' + params.toString(), { method: 'POST', body: JSON.stringify(message) }).then(r => r.json()).then(history => {
        window.postMessage({ type: 'layoutHistory', canUndo: history.canUndo, canRedo: history.canRedo }, '*');
        if (message.type !== 'savePositions') api.postMessage({ type: 'ready' });
      });
    } else if (message.type === 'exported') {
      const a = document.createElement('a');
      a.href = message.format === 'svg' ? URL.createObjectURL(new Blob([message.data], { type: 'image/svg+xml' })) : message.data;
      a.download = 'diagram.' + message.format; a.click();
    } else {
      fetch('/api/log', { method: 'POST', body: JSON.stringify(message) });
    }
  }, getState() { try { return JSON.parse(sessionStorage.getItem('view') || 'null'); } catch { return null; } },
     setState(state) { sessionStorage.setItem('view', JSON.stringify(state)); } };
  window.acquireVsCodeApi = () => api;
})();`;
                send(response, 200, 'text/html', webviewHtml({
                    nonce, cspSource: "'self'", elkScript: '/media/vendor/elk.bundled.js',
                    rendererScript: '/media/diagram-v2/renderer.js', bootstrapScript: bootstrap, connectSrc: "'self'", codiconStylesheet: '/media/vendor/codicon.css',
                }).replace('<title>SysML Diagram</title>', `<title>${escapeHtml(id)}</title>`));
                return;
            }
            if (url.pathname === '/api/diagram') {
                const index = await loadIndex();
                const view = parseViewId(index, url.searchParams.get('id') || '');
                if (!view) {
                    send(response, 200, 'application/json', JSON.stringify({ error: 'View not found' }));
                    return;
                }
                const graph = buildDiagramGraph(index, view, { showInherited: url.searchParams.get('inherited') !== 'false', maxRows: 0 });
                const file = layoutFileFor(index, view.id);
                const positions = file ? readLayout(file).views[view.id] : undefined;
                const crumbs = breadcrumb(index, view).map(c => ({ label: c.label, viewId: c.viewId }));
                // The kinds the view's element can be shown as (host/diagramPanel.ts postViewKinds).
                const shown = view.automatic ? index.get(automaticViewElementId(view.id)) : undefined;
                const kinds = shown ? availableViewKinds(index, shown).map(kind => ({
                    kind, label: VIEW_KIND_TITLES[kind].replace(/View$/, ' View'), standard: kind === defaultViewKind(shown),
                })) : [];
                send(response, 200, 'application/json', JSON.stringify({
                    title: view.name, styles: styles(theme), graph, positions, layoutFile: file, crumbs,
                    viewKinds: { type: 'viewKinds', current: view.kind, kinds }, elementId: shown && shown.id,
                }));
                return;
            }
            if (url.pathname === '/api/positions' && request.method === 'POST') {
                const body = await new Promise(resolve => {
                    let text = '';
                    request.on('data', chunk => { text += chunk; });
                    request.on('end', () => resolve(JSON.parse(text)));
                });
                const id = url.searchParams.get('id') || '';
                const file = layoutFileFor(await loadIndex(), id);
                const history = layoutHistories.get(id) || { undo: [], redo: [] };
                layoutHistories.set(id, history);
                if (file) {
                    const layout = readLayout(file);
                    const current = layout.views[id];
                    let next;
                    if (body.type === 'undoLayout' || body.type === 'redoLayout') {
                        const from = body.type === 'undoLayout' ? history.undo : history.redo;
                        const to = body.type === 'undoLayout' ? history.redo : history.undo;
                        if (from.length) {
                            to.push(current);
                            next = withViewPositions(layout, id, from.pop());
                        }
                    } else {
                        history.undo.push(current);
                        history.redo = [];
                        next = withViewPositions(layout, id, body.type === 'savePositions' ? body.positions
                            : body.type === 'showHidden' ? (current && withHidden(current, 'none'))
                                : body.nodeId && current ? withoutNode(current, body.nodeId) : undefined);
                    }
                    if (next && Object.keys(next.views).length) fs.writeFileSync(file, serializeLayoutFile(next));
                    else if (next && fs.existsSync(file)) fs.unlinkSync(file);
                }
                send(response, 200, 'application/json', JSON.stringify({ canUndo: history.undo.length > 0, canRedo: history.redo.length > 0 }));
                return;
            }
            if (url.pathname === '/api/drill') {
                const index = await loadIndex();
                const element = index.get(url.searchParams.get('element') || '');
                const view = element && drillTargets(index, element).preferred;
                send(response, 200, 'application/json', JSON.stringify({ viewId: view ? view.id : null }));
                return;
            }
            if (url.pathname === '/api/log' && request.method === 'POST') {
                let body = '';
                request.on('data', chunk => { body += chunk; });
                request.on('end', () => {
                    console.log('[webview]', body);
                    send(response, 204, 'text/plain', '');
                });
                return;
            }
            if (url.pathname.startsWith('/media/')) {
                const file = path.normalize(path.join(MEDIA, decodeURIComponent(url.pathname.slice('/media/'.length))));
                if (!file.startsWith(MEDIA + path.sep) || !fs.existsSync(file)) {
                    send(response, 404, 'text/plain', 'Not found');
                    return;
                }
                send(response, 200, MIME[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
                return;
            }
            send(response, 404, 'text/plain', 'Not found');
        } catch (error) {
            console.error(error);
            send(response, 500, 'text/plain', String(error && error.stack || error));
        }
    });

    server.listen(options.port, '127.0.0.1', () => {
        console.log(`SysML diagram preview: http://127.0.0.1:${options.port}/  (${files.length} file(s), Ctrl+C to stop)`);
    });
    const shutdown = async () => {
        server.close();
        await session.close();
        process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
}

function send(response, status, type, body) {
    response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    response.end(body);
}

function escapeHtml(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
