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

        // Fine-tuning the layout by hand: every gesture posts the view's positions to save, then draws with them.
        const renderEditable = async (graph, positions) => {
            await page.evaluate(({ graph, styles, positions }) => {
                window.hostMessages = [];
                window.postMessage(styles, '*');
                window.postMessage({ type: 'render', graph, positions, movable: true, settings: { lineJumps: true, snapGrid: 10 }, preserveView: false }, '*');
            }, { graph, styles: stylesFor('document'), positions });
            await page.waitForFunction(() => window.hostMessages.some(m => m.type === 'rendered'));
        };
        const centre = selector => page.evaluate(selector => {
            const r = document.querySelector(selector).getBoundingClientRect();
            return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }, selector);
        /** Drag from an element's centre by (dx, dy) screen pixels; the positions the webview saved, drawn again. */
        const drag = async (selector, dx, dy) => {
            const from = await centre(selector);
            await page.evaluate(() => { window.hostMessages = []; });
            await page.mouse.move(from.x, from.y);
            await page.mouse.down();
            await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 3 });
            await page.mouse.move(from.x + dx, from.y + dy, { steps: 3 });
            await page.mouse.up();
            await page.waitForFunction(() => window.hostMessages.some(m => m.type === 'rendered'));
            return page.evaluate(() => window.hostMessages.find(m => m.type === 'savePositions').positions);
        };
        const clickAt = async (selector, modifiers = []) => {
            const at = await centre(selector);
            for (const key of modifiers) await page.keyboard.down(key);
            await page.mouse.click(at.x, at.y);
            for (const key of modifiers) await page.keyboard.up(key);
        };
        const shapeBox = id => page.evaluate(id => {
            const b = document.querySelector(`#stage g.sysml-node[data-id="${id}"] > .sysml-node-shape`).getBBox();
            return { x: b.x, y: b.y, width: b.width, height: b.height };
        }, id);
        const part1 = 'Fixture::context::part1';
        const part2 = 'Fixture::context::part2';
        const connection = graphOf('t11-connection');
        await renderEditable(connection);
        const before = await shapeBox(part1);
        await clickAt(`#stage g.sysml-node[data-id="${part1}"] > .sysml-node-shape`);
        assert.equal(await page.evaluate(() => document.querySelectorAll('#stage .sysml-edit-handle').length), 8, 'a selected node has eight resize handles');
        let saved = await drag('#stage .sysml-edit-handle--se', 60, 40);
        assert.ok(saved.nodes[part1].width > before.width && saved.nodes[part1].height > before.height, 'resizing saves the node\'s size');
        const resized = await shapeBox(part1);
        assert.ok(resized.width > before.width + 20, `the node is drawn with its new size (${before.width} → ${resized.width})`);

        saved = await drag('#stage [data-label^="edge:"]', 0, -40);
        assert.ok(Object.keys(saved.labels || {}).some(key => key.startsWith('edge:')), 'dragging an edge label saves its offset');
        assert.ok(saved.nodes[part1].width, 'the node keeps its size when a label moves');

        // A point on the edge's line, a third of the way along (its label sits at the middle).
        const onEdge = await page.evaluate(() => {
            const line = document.querySelector('#stage g.sysml-edge .sysml-edge-line');
            const p = line.getPointAtLength(line.getTotalLength() / 3).matrixTransform(line.getScreenCTM());
            return { x: p.x, y: p.y };
        });
        await page.mouse.click(onEdge.x, onEdge.y);
        assert.ok(await page.evaluate(() => document.querySelectorAll('#stage .sysml-edit-grip').length > 0), 'a selected edge shows grips on its segments');
        saved = await drag('#stage .sysml-edit-grip', 30, 30);
        assert.equal(Object.keys(saved.edges || {}).length, 1, 'dragging a segment saves the edge\'s route');

        // Shift+click selects a second node; Arrange lines them up by the first.
        await renderEditable(connection);
        await clickAt(`#stage g.sysml-node[data-id="${part1}"] > .sysml-node-shape`);
        await clickAt(`#stage g.sysml-node[data-id="${part2}"] > .sysml-node-shape`, ['Shift']);
        assert.equal(await page.evaluate(() => document.getElementById('arrange').disabled), false, 'Arrange is enabled with two nodes selected');
        await page.evaluate(() => { window.hostMessages = []; });
        await page.selectOption('#arrange', 'alignTop');
        await page.waitForFunction(() => window.hostMessages.some(m => m.type === 'rendered'));
        const [top1, top2] = [await shapeBox(part1), await shapeBox(part2)];
        assert.ok(Math.abs(top1.y - top2.y) < 0.5, `Align Top lines the nodes up (${top1.y}, ${top2.y})`);

        // Ctrl+Z and Ctrl+Shift+Z ask the host to undo and redo; the panel keeps the history.
        await page.evaluate(() => { window.hostMessages = []; });
        await page.keyboard.press('Control+z');
        await page.keyboard.press('Control+Shift+z');
        assert.deepEqual(await page.evaluate(() => window.hostMessages.map(m => m.type)), ['undoLayout', 'redoLayout']);
        await page.evaluate(() => window.postMessage({ type: 'layoutHistory', canUndo: true, canRedo: false }, '*'));
        await page.waitForFunction(() => !document.getElementById('undo-layout').disabled && document.getElementById('redo-layout').disabled);

        // Hidden elements are left out, and Show Hidden says how many.
        await renderEditable(connection, { nodes: {}, hidden: [part2] });
        assert.equal(await page.evaluate(id => !!document.querySelector(`#stage g.sysml-node[data-id="${id}"]`), part2), false, 'a hidden node is not drawn');
        assert.equal(await page.evaluate(() => document.querySelectorAll('#stage g.sysml-edge').length), 0, 'nor are its edges');
        assert.equal(await page.evaluate(() => document.getElementById('hidden-count').textContent), '1');
        assert.match(await page.evaluate(() => document.getElementById('show-hidden').title), /Show the 1 element hidden/);

        // A port dragged onto another side of its node stays there.
        const ports = graphOf('t09-part-with-ports');
        await renderEditable(ports);
        const portSide = () => page.evaluate(() => {
            // p4: a port without nested ports (a port with them only slides along its side).
            const port = document.querySelector('#stage g.sysml-port[data-id="Fixture::part1.p4"]');
            const node = port.closest('g.sysml-node').querySelector(':scope > .sysml-node-shape').getBBox();
            const b = port.querySelector('.sysml-port-shape').getBBox();
            return { id: port.getAttribute('data-id'), side: Math.abs(b.x + b.width / 2 - node.x) < 2 ? 'left' : Math.abs(b.x + b.width / 2 - node.x - node.width) < 2 ? 'right' : 'other' };
        });
        const port = await portSide();
        const node = await page.evaluate(id => {
            const r = document.querySelector(`#stage g.sysml-port[data-id="${id}"]`).closest('g.sysml-node').querySelector(':scope > .sysml-node-shape').getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
        }, port.id);
        const portCentre = await centre(`#stage g.sysml-port[data-id="${port.id}"] .sysml-port-shape`);
        const targetX = port.side === 'left' ? node.x + node.width : node.x;
        saved = await drag(`#stage g.sysml-port[data-id="${port.id}"] .sysml-port-shape`, targetX - portCentre.x, 0);
        const wanted = port.side === 'left' ? 'right' : 'left';
        assert.equal(saved.ports[port.id].side, wanted, 'the port is saved on the side it was dropped on');
        assert.equal((await portSide()).side, wanted, 'and drawn there');

        // The editing overlay is not part of an export.
        await clickAt('#stage g.sysml-node > .sysml-node-shape');
        await page.evaluate(() => { window.hostMessages = []; window.postMessage({ type: 'export', format: 'svg' }, '*'); });
        await page.waitForFunction(() => window.hostMessages.some(m => m.type === 'exported'));
        const plain = await page.evaluate(() => window.hostMessages.find(m => m.type === 'exported').data);
        assert.ok(!/sysml-edit-|data-vscode-context/.test(plain), 'no handles, hit lines or menu context in an export');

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
