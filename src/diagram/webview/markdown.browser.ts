/**
 * Markdown preview script (`media/diagram-v2/markdown.js`): draws the
 * `sysmlv2-view` fences that src/markdown/markdownItPlugin.ts turned into
 * `<div class="sysml-md" data-graph="…">`, with the document-style pipeline
 * and the document theme (base.css and document.css are preview styles).
 * The figure is a static SVG, as in a report.
 *
 * ELK comes from media/vendor/elk.bundled.js, loaded before this script.
 */

import type { ElkLike } from '../layout/layout';
import { metricsFromProperties } from '../layout/metrics';
import { renderDiagram } from '../pipeline';
import type { DiagramGraph } from '../views/graph';
import { CanvasMeasurer } from './canvasMeasurer.browser';

declare const ELK: new () => ElkLike;

const THEME_CLASS = 'sysml-theme-document';
const SVG_NS = 'http://www.w3.org/2000/svg';

let elk: ElkLike | undefined;
let probe: SVGSVGElement | undefined;
/** The graph each figure was drawn from, so an unchanged figure is not drawn again. */
const drawn = new WeakMap<Element, string>();

function measuringProbe(): SVGSVGElement {
    if (probe?.isConnected) return probe;
    probe = document.createElementNS(SVG_NS, 'svg');
    probe.setAttribute('class', `sysml-diagram ${THEME_CLASS}`);
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden';
    document.body.appendChild(probe);
    return probe;
}

async function draw(figure: HTMLElement, data: string): Promise<void> {
    drawn.set(figure, data);
    try {
        elk ??= new ELK();
        const graph = JSON.parse(data) as DiagramGraph;
        const svgProbe = measuringProbe();
        const computed = getComputedStyle(svgProbe);
        const metrics = metricsFromProperties(property => computed.getPropertyValue(property));
        const result = await renderDiagram(graph, {
            elk, measurer: new CanvasMeasurer(svgProbe), metrics, lineJumps: true, svg: { classes: [THEME_CLASS] },
        });
        if (drawn.get(figure) !== data) return;
        figure.innerHTML = result.svg;
        figure.classList.add('sysml-md-ready');
    } catch (error) {
        figure.textContent = `Unable to draw the SysML diagram: ${error instanceof Error ? error.message : String(error)}`;
        figure.classList.add('sysml-md-error');
        figure.setAttribute('role', 'alert');
    }
}

function update(): void {
    for (const figure of document.querySelectorAll<HTMLElement>('.sysml-md[data-graph]')) {
        const data = figure.dataset.graph ?? '';
        if (drawn.get(figure) !== data) void draw(figure, data);
    }
}

const observer = new MutationObserver(update);
function start(): void {
    observer.observe(document.body, { childList: true, subtree: true });
    update();
}
window.addEventListener('vscode.markdown.updateContent', update);
window.addEventListener('pagehide', () => observer.disconnect());
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
