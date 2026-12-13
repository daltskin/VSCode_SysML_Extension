/**
 * Browser test of the document-style diagram webview: each built-in theme
 * keeps the notation (dashing, hollow and filled markers, bold keywords,
 * italic compartment titles, the decomposition mark), a user stylesheet changes node sizes through
 * text measurement, and an exported SVG carries the stylesheets.
 *
 * Runs the real webview page (src/diagram/host/webviewHtml.ts) and renderer
 * bundle in Chromium. Usage: npm run test:diagram-themes
 */
require('../src/test/register-vscode-mock.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { ModelIndex } = require('../out/diagram/model/modelIndex');
const { automaticView, declaredViews } = require('../out/diagram/views/viewSpec');
const { buildDiagramGraph } = require('../out/diagram/pipeline');
const { webviewHtml } = require('../out/diagram/host/webviewHtml');

const root = path.resolve(__dirname, '..');
const origin = 'http://diagram.test';
const fixtures = path.join(root, 'src', 'test', 'fixtures', 'notation');
const themes = path.join(root, 'media', 'diagram-v2', 'themes');

function graphOf(fixture) {
    const index = new ModelIndex(JSON.parse(fs.readFileSync(path.join(fixtures, `${fixture}.sysml.lsp.json`), 'utf8')));
    return buildDiagramGraph(index, declaredViews(index)[0]);
}

/** Drive's action flow: brake and emergency call Brake, so they carry the decomposition mark. */
function callBehaviours() {
    const file = path.join(root, 'src', 'test', 'fixtures', 'navigation', 'call-behaviors.sysml.lsp.json');
    const index = new ModelIndex(JSON.parse(fs.readFileSync(file, 'utf8')));
    return buildDiagramGraph(index, automaticView(index, index.get('CallTest::Drive')));
}

function stylesFor(theme, user = '') {
    const read = file => fs.readFileSync(path.join(themes, file), 'utf8');
    return { type: 'styles', css: [read('base.css'), read(`${theme}.css`), user], themeClass: `sysml-theme-${theme}` };
}

const html = webviewHtml({
    nonce: 'testnonce', cspSource: origin,
    elkScript: `${origin}/media/vendor/elk.bundled.js`,
    rendererScript: `${origin}/media/diagram-v2/renderer.js`,
});

async function run() {
    if (!fs.existsSync(path.join(root, 'media', 'diagram-v2', 'renderer.js'))) {
        throw new Error('media/diagram-v2/renderer.js is missing: run npm run compile');
    }
    // Playwright's own Chromium if installed, otherwise the system's Edge or Chrome.
    let browser;
    for (const channel of [undefined, 'msedge', 'chrome']) {
        try {
            browser = await chromium.launch({ headless: true, channel });
            break;
        } catch (error) {
            if (channel === 'chrome') throw error;
        }
    }
    try {
        const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route(`${origin}/**`, route => {
            const pathname = new URL(route.request().url()).pathname;
            if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
            const resource = path.resolve(root, `.${decodeURIComponent(pathname)}`);
            if (!resource.startsWith(path.join(root, 'media') + path.sep)) return route.abort();
            return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(resource) });
        });
        await page.addInitScript(() => {
            window.hostMessages = [];
            window.acquireVsCodeApi = () => ({ getState: () => null, setState: () => {}, postMessage: m => window.hostMessages.push(m) });
        });
        await page.goto(origin);
        await page.waitForFunction(() => window.hostMessages.some(m => m.type === 'ready'));

        const render = async (graph, styles) => {
            await page.evaluate(({ graph, styles }) => {
                window.hostMessages = [];
                window.postMessage(styles, '*');
                window.postMessage({ type: 'render', graph, settings: { lineJumps: true }, preserveView: false }, '*');
            }, { graph, styles });
            await page.waitForFunction(() => window.hostMessages.some(m => m.type === 'rendered' || m.type === 'error'));
            const failure = await page.evaluate(() => window.hostMessages.find(m => m.type === 'error'));
            assert.equal(failure, undefined, failure && failure.message);
        };
        const style = (selector, property) => page.evaluate(({ selector, property }) => {
            const element = document.querySelector(`#stage ${selector}`);
            return element ? getComputedStyle(element).getPropertyValue(property) : undefined;
        }, { selector, property });

        const reference = graphOf('t04-membership-reference');
        const composite = graphOf('t04-membership-composite-usage');
        const rows = graphOf('t09-parts-compartment');
        const calls = callBehaviours();

        for (const theme of ['document', 'omg-spec', 'dark']) {
            await render(reference, stylesFor(theme));
            const dash = await style('.sysml-ref > .sysml-node-shape', 'stroke-dasharray');
            assert.ok(dash && dash !== 'none', `${theme}: a reference usage has a dashed outline`);
            const hollowFill = await style('.sysml-marker--hollow', 'fill');
            const hollowStroke = await style('.sysml-marker--hollow', 'stroke');
            const canvas = await style('.sysml-canvas', 'fill');
            assert.notEqual(hollowFill, hollowStroke, `${theme}: a hollow marker is not filled with the line colour`);
            assert.equal(hollowFill, canvas, `${theme}: a hollow marker is filled with the canvas colour`);

            await render(composite, stylesFor(theme));
            const filledFill = await style('.sysml-marker--filled', 'fill');
            const filledStroke = await style('.sysml-marker--filled', 'stroke');
            assert.equal(filledFill, filledStroke, `${theme}: a filled diamond is filled with the line colour`);

            await render(rows, stylesFor(theme));
            const weight = Number(await style('.sysml-text-kw', 'font-weight'));
            assert.ok(weight >= 600, `${theme}: keywords in compartment rows are bold (${weight})`);
            assert.equal(await style('.sysml-line--compartment-title', 'font-style'), 'italic', `${theme}: compartment titles are italic`);
            const plainLine = await style('.sysml-edge-line', 'stroke-dasharray');
            assert.ok(!plainLine || plainLine === 'none', `${theme}: membership lines are solid`);

            // The decomposition mark is a tool extension: shown in the working themes, not in the spec's own look.
            await render(calls, stylesFor(theme));
            const display = await style('.sysml-decomposition-mark', 'display');
            if (theme === 'omg-spec') assert.equal(display, 'none', 'omg-spec: no decomposition mark');
            else {
                assert.notEqual(display, 'none', `${theme}: actions that call a behaviour show the decomposition mark`);
                assert.equal(await style('.sysml-decomposition-mark', 'fill'), 'none', `${theme}: the mark is a stroked glyph`);
            }
        }

        // A user stylesheet changes the font; nodes are measured with it.
        const width = () => page.evaluate(() => document.querySelector('#stage .sysml-node > .sysml-node-shape').getBBox().width);
        await render(rows, stylesFor('document'));
        const normal = await width();
        await render(rows, stylesFor('document', '.sysml-diagram { --sysml-font-size: 18px; --sysml-small-font-size: 16px; }'));
        const large = await width();
        assert.ok(large > normal * 1.2, `a larger font from a user stylesheet widens nodes (${normal} → ${large})`);

        // Exported SVG embeds the stylesheets so it looks the same outside VS Code.
        await page.evaluate(() => { window.hostMessages = []; window.postMessage({ type: 'export', format: 'svg' }, '*'); });
        await page.waitForFunction(() => window.hostMessages.some(m => m.type === 'exported'));
        const exported = await page.evaluate(() => window.hostMessages.find(m => m.type === 'exported').data);
        assert.match(exported, /^<svg[^>]*class="sysml-diagram/);
        assert.match(exported, /<style>[\s\S]*--sysml-font-size: 18px/);
        assert.ok(!/class="[^"]*sysml-selected/.test(exported), 'selection is not exported');

        // The live diagram: a badge and a Lock button, and a reveal sent with a render waits for it.
        assert.equal(await page.evaluate(() => document.getElementById('lock-live').hidden), true, 'no Lock button on an ordinary diagram');
        await page.evaluate(() => window.postMessage({ type: 'live', live: true }, '*'));
        await page.waitForFunction(() => !document.getElementById('lock-live').hidden && !document.getElementById('live-badge').hidden);
        await page.evaluate(() => { window.hostMessages = []; document.getElementById('lock-live').click(); });
        assert.ok(await page.evaluate(() => window.hostMessages.some(m => m.type === 'lockLive')), 'Lock asks the host to lock the live diagram');
        await page.evaluate(({ graph, styles }) => {
            window.hostMessages = [];
            window.postMessage(styles, '*');
            window.postMessage({ type: 'render', graph, settings: { lineJumps: true }, preserveView: false }, '*');
            window.postMessage({ type: 'reveal', elementIds: ['CallTest::Drive::brake'] }, '*');
        }, { graph: calls, styles: stylesFor('document') });
        await page.waitForFunction(() => window.hostMessages.some(m => m.type === 'rendered'));
        assert.ok(await page.evaluate(() => !!document.querySelector('#stage [data-element="CallTest::Drive::brake"].sysml-selected')),
            'an element revealed while the diagram is laid out is selected once it is drawn');

        assert.deepEqual(errors, [], 'no page errors');
        console.log('diagram theme tests passed');
    } finally {
        await browser.close();
    }
}

run().catch(error => {
    console.error(error);
    process.exit(1);
});
