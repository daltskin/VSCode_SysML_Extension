#!/usr/bin/env node
'use strict';
/**
 * Gallery of every diagram the renderer draws, for review: each notation
 * fixture (one per specification row) and, through the language server, the
 * declared and automatic views of every sample model. The diagrams are drawn
 * in a browser with the Markdown preview script (the same pipeline and text
 * measurement as the webview) and saved as one self-contained HTML file.
 *
 * Usage:
 *   npm run compile
 *   node scripts/diagram-gallery.cjs [--theme document|omg-spec|dark] [--out out/diagram-gallery/index.html] [--samples samples]
 */
const fs = require('node:fs');
const path = require('node:path');
const { startLspSession } = require('./lib/lspSession.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'out', 'diagram');
const MEDIA = path.join(ROOT, 'media');
const FIXTURES = [
    path.join(ROOT, 'src', 'test', 'fixtures', 'notation'),
    path.join(ROOT, 'src', 'test', 'fixtures', 'views'),
];

function parseArgs(argv) {
    const options = { theme: 'document', out: path.join(ROOT, 'out', 'diagram-gallery', 'index.html'), samples: path.join(ROOT, 'samples') };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--theme') options.theme = argv[++i];
        else if (arg === '--out') options.out = path.resolve(argv[++i]);
        else if (arg === '--samples') options.samples = path.resolve(argv[++i]);
    }
    return options;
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
const { declaredViews, automaticViews, defaultViewKind, VIEW_KIND_TITLES } = requireOut('views/viewSpec.js');
const { buildDiagramGraph } = requireOut('pipeline.js');
const { DEFAULT_NODE_OPTIONS } = requireOut('views/common.js');

function escapeHtml(text) {
    return String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

/** Each notation fixture: its specification rows and the view it declares. */
function fixtureDiagrams() {
    const diagrams = [];
    for (const dir of FIXTURES) {
        for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.sysml')).sort()) {
            const source = fs.readFileSync(path.join(dir, file), 'utf8');
            const model = JSON.parse(fs.readFileSync(path.join(dir, `${file}.lsp.json`), 'utf8'));
            const index = new ModelIndex(model, [undefined]);
            const [view] = declaredViews(index);
            if (!view) continue;
            const options = JSON.parse(/^\/\/ view-options: (.*)$/m.exec(source)?.[1] ?? '{}');
            const rows = [...source.matchAll(/^\/\/ spec: (.*)$/gm)].map(match => match[1]);
            diagrams.push({
                title: file.replace(/\.sysml$/, ''),
                subtitle: `${VIEW_KIND_TITLES[view.kind]} · ${rows.join('; ') || 'no specification row'}`,
                source,
                graph: buildDiagramGraph(index, view, { ...DEFAULT_NODE_OPTIONS, ...options }),
            });
        }
    }
    return diagrams;
}

/** The sample models: each file on its own, a folder as one model. */
function sampleGroups(folder) {
    const groups = [];
    for (const entry of fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) {
            const files = fs.readdirSync(full).filter(name => /\.sysml$/i.test(name)).sort().map(name => path.join(full, name));
            if (files.length) groups.push({ name: entry.name, files });
        } else if (/\.sysml$/i.test(entry.name)) {
            groups.push({ name: entry.name, files: [full] });
        }
    }
    return groups;
}

/**
 * The views worth looking at in a model: every declared view, a General View
 * of each package, and the automatic view of each definition and top-level
 * usage that has members of its own.
 */
function modelViews(index) {
    const views = declaredViews(index).map(view => ({ view, group: 'declared' }));
    const seen = new Set(views.map(({ view }) => view.id));
    const visit = element => {
        const own = element.kind === 'package' || element.kind === 'library package'
            || (defaultViewKind(element) && index.children(element.id).length > 0
                && (element.isDefinition || index.owner(element)?.kind === 'package'));
        if (own) {
            for (const view of automaticViews(index, element)) {
                if (!seen.has(view.id)) {
                    seen.add(view.id);
                    views.push({ view, group: 'automatic' });
                }
            }
        }
        for (const child of index.children(element.id)) visit(child);
    };
    for (const root of index.roots) visit(root);
    return views;
}

async function sampleDiagrams(folder) {
    const groups = sampleGroups(folder);
    const session = await startLspSession(folder);
    const result = [];
    try {
        for (const group of groups) {
            const models = [];
            for (const file of group.files) models.push(await session.model(file, ['elements', 'relationships', 'diagnostics']));
            const index = new ModelIndex(models, group.files, group.files.map(file => fs.readFileSync(file, 'utf8')));
            const diagrams = [];
            for (const { view, group: kind } of modelViews(index)) {
                const graph = buildDiagramGraph(index, view, { ...DEFAULT_NODE_OPTIONS, maxRows: 0 });
                if (!graph.nodes.length) continue;
                // An automatic view of an element with nothing to draw inside it is a single empty box.
                const lone = graph.nodes.length === 1 && !graph.nodes[0].children.length && !graph.nodes[0].ports.length && !graph.edges.length;
                if (kind === 'automatic' && view.kind !== 'general' && lone) continue;
                diagrams.push({
                    title: view.name,
                    subtitle: `${VIEW_KIND_TITLES[view.kind]} · ${kind === 'declared' ? 'view in the model' : 'automatic view'}`
                        + (view.exposes.length ? ` · expose ${view.exposes.map(e => e.text).join(', ')}` : ''),
                    graph,
                });
            }
            result.push({ name: group.name, diagrams });
        }
    } finally {
        await session.close();
    }
    return result;
}

function page(sections, theme) {
    const read = file => fs.readFileSync(file, 'utf8');
    const themes = path.join(MEDIA, 'diagram-v2', 'themes');
    const css = [read(path.join(themes, 'base.css')), read(path.join(themes, `${theme}.css`))].join('\n');
    const nav = sections.map((section, i) => `<li><a href="#s${i}">${escapeHtml(section.name)}</a> <small>(${section.diagrams.length})</small></li>`).join('');
    let n = 0;
    const body = sections.map((section, i) => `
<section id="s${i}">
  <h2>${escapeHtml(section.name)}</h2>
  ${section.intro ? `<p class="intro">${escapeHtml(section.intro)}</p>` : ''}
  ${section.diagrams.map(diagram => `
  <article class="diagram" id="d${n++}">
    <h3>${escapeHtml(diagram.title)}</h3>
    <p class="subtitle">${escapeHtml(diagram.subtitle)}</p>
    <div class="sysml-md" data-graph="${escapeHtml(JSON.stringify(diagram.graph))}"></div>
    ${diagram.source ? `<details><summary>SysML</summary><pre>${escapeHtml(diagram.source)}</pre></details>` : ''}
  </article>`).join('')}
</section>`).join('');
    const total = sections.reduce((sum, section) => sum + section.diagrams.length, 0);
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SysML v2 diagram gallery</title>
<meta name="claude:search" content="A gallery of SysML v2 diagrams drawn in the document style: General, Interconnection, Action Flow, State Transition and Sequence Views. Each card shows one diagram with its view kind and, for the notation examples, the specification row and SysML source. Scroll through the sections or jump to a sample model.">
<style>
${css}
body { margin: 0; font-family: Inter, "Segoe UI", system-ui, sans-serif; color: #1f2933; background: #f4f5f7; }
header { padding: 24px 32px 8px; }
header h1 { margin: 0 0 4px; font-size: 22px; }
header p { margin: 0; color: #52606d; font-size: 14px; }
nav ul { margin: 12px 0 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 13px; }
nav a { color: #1f4e8c; text-decoration: none; }
main { padding: 0 32px 48px; }
section h2 { margin: 32px 0 4px; font-size: 18px; border-bottom: 1px solid #cbd2d9; padding-bottom: 4px; }
.intro { color: #52606d; font-size: 13px; margin: 4px 0 12px; }
.diagram { background: #fff; border: 1px solid #d9dee4; border-radius: 4px; margin: 16px 0; padding: 12px 16px; overflow-x: auto; }
.diagram h3 { margin: 0; font-size: 14px; }
.subtitle { margin: 2px 0 10px; color: #616e7c; font-size: 12px; }
.sysml-md { min-height: 40px; }
details { margin-top: 8px; font-size: 12px; }
pre { background: #f7f8fa; padding: 8px; border-radius: 3px; overflow-x: auto; }
</style>
</head>
<body>
<header>
  <h1>SysML v2 diagram gallery</h1>
  <p>${total} diagrams in the ${escapeHtml(theme)} theme: every notation fixture (one per specification row) and the views of every sample model.</p>
  <nav><ul>${nav}</ul></nav>
</header>
<main>${body}</main>
</body>
</html>`;
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    for (const file of ['vendor/elk.bundled.js', 'diagram-v2/markdown.js']) {
        if (!fs.existsSync(path.join(MEDIA, file))) throw new Error(`Missing media/${file}: run "npm run build:diagram" first.`);
    }
    const sections = [
        { name: 'Specification rows', intro: 'Each notation fixture: the textual notation of a row of the representative notation tables, drawn by the renderer.', diagrams: fixtureDiagrams() },
        ...(await sampleDiagrams(options.samples)).map(group => ({ name: `Sample: ${group.name}`, diagrams: group.diagrams })),
    ];
    const html = page(sections, options.theme);

    // Draw every figure in a browser with the Markdown preview script, then keep the finished page.
    const { chromium } = require('playwright');
    const browser = await chromium.launch();
    try {
        const tab = await browser.newPage({ viewport: { width: 1400, height: 900 } });
        await tab.setContent(html);
        await tab.addScriptTag({ path: path.join(MEDIA, 'vendor', 'elk.bundled.js') });
        await tab.addScriptTag({ path: path.join(MEDIA, 'diagram-v2', 'markdown.js') });
        await tab.waitForFunction(() => [...document.querySelectorAll('.sysml-md')]
            .every(figure => figure.classList.contains('sysml-md-ready') || figure.classList.contains('sysml-md-error')), undefined, { timeout: 300000 });
        const errors = await tab.$$eval('.sysml-md-error', figures => figures.map(f => `${f.closest('article')?.querySelector('h3')?.textContent}: ${f.textContent}`));
        await tab.$$eval('.sysml-md', figures => figures.forEach(f => f.removeAttribute('data-graph')));
        await tab.$$eval('script, svg[aria-hidden="true"]', nodes => nodes.forEach(n => n.remove()));
        const finished = `<!DOCTYPE html>\n${await tab.evaluate(() => document.documentElement.outerHTML)}`;
        fs.mkdirSync(path.dirname(options.out), { recursive: true });
        fs.writeFileSync(options.out, finished);
        const count = sections.reduce((sum, section) => sum + section.diagrams.length, 0);
        console.log(`${count} diagrams written to ${path.relative(process.cwd(), options.out)}`);
        for (const error of errors) console.warn(`  could not draw ${error}`);
    } finally {
        await browser.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
