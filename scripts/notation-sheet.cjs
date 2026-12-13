#!/usr/bin/env node
'use strict';
/**
 * Reference sheet for reviewing the diagram notation: every conformance
 * fixture (src/test/fixtures/notation) rendered by the extension, next to
 * its specification row and, when a SysML-v2-Release checkout is given, the
 * graphical BNF figures of the productions it uses.
 *
 * The specification figures are read from your own checkout at run time and
 * are not stored in this repository.
 *
 * Usage:
 *   npm run compile
 *   node scripts/notation-sheet.cjs [--release ../SysML-v2-Release] [--theme document|omg-spec|dark] [--filter t09|t25] [--out out/notation-sheet]
 *
 * Then open out/notation-sheet/index.html.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const FIXTURES = path.join(ROOT, 'src', 'test', 'fixtures', 'notation');
const THEMES = path.join(ROOT, 'media', 'diagram-v2', 'themes');

function parseArgs(argv) {
    const options = { release: undefined, theme: 'document', filter: '', out: path.join(ROOT, 'out', 'notation-sheet') };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--release') options.release = path.resolve(argv[++i]);
        else if (arg === '--theme') options.theme = argv[++i];
        else if (arg === '--filter') options.filter = argv[++i];
        else if (arg === '--out') options.out = path.resolve(argv[++i]);
        else throw new Error(`Unknown argument ${arg}`);
    }
    return options;
}

function requireOut(file) {
    const full = path.join(ROOT, 'out', 'diagram', file);
    if (!fs.existsSync(full)) {
        console.error(`Missing ${path.relative(ROOT, full)}: run "npm run compile" first.`);
        process.exit(1);
    }
    return require(full);
}

function productionsOf(graph) {
    const found = new Set([graph.frame.production]);
    const visitPort = port => {
        found.add(port.production);
        port.ports.forEach(visitPort);
    };
    const visitNode = node => {
        found.add(node.production);
        node.compartments.forEach(c => found.add(c.production));
        node.ports.forEach(visitPort);
        node.children.forEach(visitNode);
    };
    graph.nodes.forEach(visitNode);
    graph.edges.forEach(e => found.add(e.production));
    return [...found].sort();
}

function escapeHtml(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    const { ModelIndex } = requireOut('model/modelIndex.js');
    const { declaredViews } = requireOut('views/viewSpec.js');
    const { buildDiagramGraph, renderDiagram } = requireOut('pipeline.js');
    const { DEFAULT_NODE_OPTIONS } = requireOut('views/common.js');
    const { FixedWidthMeasurer } = requireOut('notation/text.js');
    const ELK = require('elkjs/lib/elk.bundled.js');
    const elk = new ELK();

    const bnfDir = options.release ? path.join(options.release, 'bnf', 'images') : undefined;
    if (bnfDir && !fs.existsSync(bnfDir)) throw new Error(`No bnf/images in ${options.release}`);
    const figuresOut = path.join(options.out, 'bnf');
    fs.mkdirSync(options.out, { recursive: true });
    if (bnfDir) fs.mkdirSync(figuresOut, { recursive: true });

    const theme = ['document', 'omg-spec', 'dark'].includes(options.theme) ? options.theme : 'document';
    const css = fs.readFileSync(path.join(THEMES, 'base.css'), 'utf8') + '\n' + fs.readFileSync(path.join(THEMES, `${theme}.css`), 'utf8');

    const rows = [];
    const sources = fs.readdirSync(FIXTURES).filter(name => name.endsWith('.sysml') && options.filter.split('|').some(part => name.includes(part))).sort();
    for (const source of sources) {
        const text = fs.readFileSync(path.join(FIXTURES, source), 'utf8');
        const spec = /^\/\/ spec: (.*)$/m.exec(text)?.[1] ?? '(no specification row)';
        const lsp = path.join(FIXTURES, `${source}.lsp.json`);
        if (!fs.existsSync(lsp)) {
            rows.push(`<section><h3>${escapeHtml(source)}</h3><p class="missing">No captured model: run npm run fixtures:update.</p></section>`);
            continue;
        }
        const index = new ModelIndex(JSON.parse(fs.readFileSync(lsp, 'utf8')), [undefined], [text]);
        const view = declaredViews(index)[0];
        if (!view) continue;
        const viewOptions = JSON.parse(/^\/\/ view-options: (.*)$/m.exec(text)?.[1] ?? '{}');
        const graph = buildDiagramGraph(index, view, { ...DEFAULT_NODE_OPTIONS, ...viewOptions });
        const result = await renderDiagram(graph, { elk, measurer: new FixedWidthMeasurer(12), svg: { classes: [`sysml-theme-${theme}`] } });
        const figures = productionsOf(graph).map(production => {
            if (!bnfDir) return `<li>${escapeHtml(production)}</li>`;
            const file = path.join(bnfDir, `${production}.svg`);
            if (!fs.existsSync(file)) return `<li>${escapeHtml(production)} <small>(no figure)</small></li>`;
            fs.copyFileSync(file, path.join(figuresOut, `${production}.svg`));
            return `<li><figure><img src="bnf/${encodeURIComponent(production)}.svg" alt="${escapeHtml(production)}"><figcaption>${escapeHtml(production)}</figcaption></figure></li>`;
        }).join('');
        const textual = text.split('\n').filter(line => !line.startsWith('// spec:')).join('\n').trim();
        rows.push(`<section>
<h3>${escapeHtml(spec)}</h3>
<div class="row">
<div class="ours"><div class="label">Rendered (${escapeHtml(source)})</div>${result.svg}</div>
<div class="spec"><div class="label">Productions${bnfDir ? ' (graphical BNF, SysML v2 Release)' : ''}</div><ul class="${bnfDir ? 'figures' : 'names'}">${figures}</ul>
<details><summary>Textual notation</summary><pre>${escapeHtml(textual)}</pre></details></div>
</div>
</section>`);
    }

    const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>SysML v2 notation sheet</title>
<style>
body { font: 13px "Segoe UI", Arial, sans-serif; margin: 24px; background: #f0f0f0; color: #222; }
section { background: #fff; margin: 0 0 18px; padding: 12px 16px; border: 1px solid #ddd; }
h3 { margin: 0 0 10px; font-size: 14px; }
.row { display: flex; gap: 24px; align-items: flex-start; flex-wrap: wrap; }
.label { color: #666; font-size: 11px; margin-bottom: 4px; }
.figures { list-style: none; padding: 0; margin: 0; display: flex; flex-wrap: wrap; gap: 12px; }
.figures img { max-width: 220px; max-height: 160px; border: 1px solid #eee; }
figure { margin: 0; } figcaption { font-size: 11px; color: #666; }
.names { margin: 0; padding-left: 18px; columns: 2; }
pre { background: #f7f7f7; padding: 8px; font-size: 12px; }
.missing { color: #a00; }
</style>
<style>${css}</style>
</head><body>
<h2>SysML v2 notation sheet</h2>
<p>${rows.length} fixture(s) · theme ${escapeHtml(theme)} · text measured with the fixed-width test measurer${bnfDir ? '' : ' · pass --release &lt;SysML-v2-Release checkout&gt; to show the BNF figures'}</p>
${rows.join('\n')}
</body></html>`;
    const out = path.join(options.out, 'index.html');
    fs.writeFileSync(out, html);
    console.log(`Wrote ${path.relative(process.cwd(), out)} (${rows.length} fixtures)`);
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
