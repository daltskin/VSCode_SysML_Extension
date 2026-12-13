// Preview of Markdown diagram fences outside VS Code: renders a Markdown file
// with the extension's markdown-it plugin against the real language server, and
// serves it with the preview scripts and styles that package.json contributes to
// the built-in Markdown preview.
//
//   npm run preview:markdown                       samples/markdown-views.md
//   npm run preview:markdown -- docs/report.md     another file in the repository
require('../src/test/register-vscode-mock.cjs');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { fork } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const rpc = require('vscode-jsonrpc/node');
const { URI, Utils } = require('vscode-uri');
const vscode = require('vscode');
const MarkdownIt = require('markdown-it');
const { DiagramCache } = require('../out/markdown/diagramCache');
const { installMarkdownPlugin } = require('../out/markdown/markdownItPlugin');

const root = path.resolve(__dirname, '..');
const port = Number(process.env.PORT || 45189);
const file = path.resolve(root, process.argv[2] || 'samples/markdown-views.md');
const contributes = require('../package.json').contributes;
const child = fork(require('sysml-v2-lsp').serverPath, ['--node-ipc'], { silent: true });
const connection = rpc.createMessageConnection(new rpc.IPCMessageReader(child), new rpc.IPCMessageWriter(child));
connection.onRequest('workspace/configuration', ({ items }) => items.map(() => ({})));
connection.onRequest('client/registerCapability', () => null);
connection.listen();
vscode.Uri.joinPath = (base, ...segments) => Utils.joinPath(URI.from(base), ...segments);
vscode.workspace.workspaceFolders = [{ uri: URI.file(root) }];
vscode.workspace.textDocuments = [];
const opened = new Set();
const cache = new DiagramCache(async uri => {
    if (!opened.has(uri)) {
        const text = fs.readFileSync(URI.parse(uri).fsPath, 'utf8');
        await connection.sendNotification('textDocument/didOpen', {
            textDocument: { uri, languageId: 'sysml', version: 1, text },
        });
        opened.add(uri);
    }
    return connection.sendRequest('sysml/model', { textDocument: { uri } });
}, () => undefined);
const markdown = installMarkdownPlugin(new MarkdownIt(), cache);

/** Renders until no fence is loading any more (the cache loads models in the background). */
async function render() {
    const environment = { currentDocument: URI.file(file).toString() };
    const source = fs.readFileSync(file, 'utf8');
    let html = markdown.render(source, environment);
    for (let attempt = 0; html.includes('sysml-md-loading') && attempt < 200; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 50));
        html = markdown.render(source, environment);
    }
    return html;
}

async function start() {
    await connection.sendRequest('initialize', {
        processId: process.pid, rootUri: URI.file(root).toString(),
        workspaceFolders: [{ uri: URI.file(root).toString(), name: 'SysML' }],
        capabilities: { workspace: { configuration: true } },
    });
    await connection.sendNotification('initialized', {});
    const server = http.createServer(async (request, response) => {
        try {
            const url = new URL(request.url, `http://127.0.0.1:${port}`);
            if (url.pathname === '/') {
                const nonce = randomBytes(16).toString('hex');
                const styles = contributes['markdown.previewStyles'].map(href => `<link rel="stylesheet" href="${href.slice(1)}">`).join('');
                const scripts = contributes['markdown.previewScripts'].map(src => `<script nonce="${nonce}" src="${src.slice(1)}"></script>`).join('');
                response.setHeader('Content-Type', 'text/html; charset=utf-8');
                response.setHeader('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self';`);
                response.end('<!doctype html><html><head><meta charset="utf-8">' + styles
                    + '<style>body{max-width:980px;margin:24px auto;padding:0 24px;font:14px/1.6 system-ui,sans-serif;color:#1f2328}</style>'
                    + '</head><body class="vscode-light">' + await render() + scripts + '</body></html>');
                return;
            }
            const resource = path.resolve(root, '.' + decodeURIComponent(url.pathname));
            if (!resource.startsWith(path.join(root, 'media') + path.sep)) {
                response.writeHead(404).end();
                return;
            }
            response.setHeader('Content-Type', path.extname(resource) === '.js' ? 'text/javascript' : 'text/css');
            response.end(fs.readFileSync(resource));
        } catch (error) {
            response.writeHead(500, { 'Content-Type': 'text/plain' });
            response.end(error.message);
        }
    });
    const close = () => { cache.dispose(); connection.dispose(); child.kill(); server.close(); };
    server.on('error', error => { console.error(error); close(); process.exitCode = 1; });
    server.listen(port, '127.0.0.1', () => console.log(`Markdown diagrams (${path.relative(root, file)}): http://127.0.0.1:${port}`));
    process.on('SIGINT', close);
    process.on('SIGTERM', close);
}

start().catch(error => { console.error(error); connection.dispose(); child.kill(); process.exitCode = 1; });
