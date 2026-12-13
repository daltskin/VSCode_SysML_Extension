/**
 * HTML of the SysML › Properties view: a property sheet (views/properties.ts)
 * drawn as the element's node on a diagram, with the shared UI stylesheet
 * (media/ui/sysml-ui.css). Pure, so the browser preview and tests use it too.
 */

import type { TextLine } from '../notation/text';
import type { PropertySheet } from '../views/properties';

export interface PropertiesHtmlOptions {
    readonly nonce: string;
    readonly cspSource: string;
    readonly stylesheet: string;
}

export type PropertiesContent =
    | { readonly kind: 'sheet'; readonly sheet: PropertySheet }
    | { readonly kind: 'empty'; readonly message: string };

const escape = (text: string): string => text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function textLine(text: TextLine, className = ''): string {
    const segments = text.segments.map(segment => `<span class="t-${segment.kind}">${escape(segment.text)}</span>`).join('');
    return `<div class="ui-line--${text.role}${className ? ` ${className}` : ''}">${segments}</div>`;
}

export function propertiesBody(content: PropertiesContent): string {
    if (content.kind === 'empty') return `<div class="ui-empty">${escape(content.message)}</div>`;
    const sheet = content.sheet;
    const classes = ['ui-node', `ui-category-${sheet.category}`, ...sheet.classes];
    if (sheet.corner === 'rounded') classes.push('ui-node--rounded');
    if (sheet.dashed) classes.push('ui-node--dashed');
    if (sheet.hasErrors) classes.push('ui-has-error');
    const header = sheet.header.map(line => line.role === 'keyword'
        ? `<div class="ui-keyword">${escape(line.segments.map(s => s.text).join(''))}</div>`
        : textLine(line)).join('');
    const sections = sheet.sections.map(section => {
        const rows = section.rows.map(row => {
            const target = row.targetId ? ` data-target="${escape(row.targetId)}" role="link" tabindex="0" title="Go to ${escape(row.targetId)}"` : '';
            const label = row.label ? `<span class="ui-row__label">${escape(row.label)}</span>` : '';
            const value = row.text.segments.map(segment => `<span class="t-${segment.kind}">${escape(segment.text)}</span>`).join('');
            return `<div class="ui-row"${target}>${label}<span class="ui-row__value">${value}</span></div>`;
        }).join('');
        const more = section.truncated ? '<div class="ui-row ui-row--more">…</div>' : '';
        return `<section class="ui-compartment"><div class="ui-compartment__title">${escape(section.title)}</div>${rows}${more}</section>`;
    }).join('');
    const actions = [
        sheet.diagramViewId ? `<button class="ui-button ui-button--primary" data-open="${escape(sheet.diagramViewId)}" title="Open the element's diagram">Open Diagram</button>` : '',
        sheet.definitionViewId ? `<button class="ui-button" data-open="${escape(sheet.definitionViewId)}" title="Open the diagram of the definition it is typed by">Definition Diagram</button>` : '',
        sheet.source ? `<button class="ui-button" data-source="${escape(sheet.elementId)}" title="Show the declaration in the editor">Go to Source</button>` : '',
        sheet.source ? `<button class="ui-button" data-analyze="${escape(sheet.elementId)}" title="What breaks if it is removed, which requirements it affects (Impact Analysis)">Analyze Impact</button>` : '',
    ].filter(Boolean).join('');
    const footer = actions ? `<div class="ui-actions">${actions}</div>` : '';
    return `<div class="${classes.map(escape).join(' ')}" data-element="${escape(sheet.elementId)}">`
        + `<div class="ui-node__header">${header}</div>${sections}</div>${footer}`;
}

export function propertiesHtml(options: PropertiesHtmlOptions, content: PropertiesContent): string {
    const { nonce } = options;
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${options.cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}'; font-src ${options.cspSource};">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${options.stylesheet}">
<title>SysML Properties</title>
</head>
<body class="sysml-ui sysml-ui-sidebar">
<main id="content" class="ui-page ui-page--compact" aria-live="polite">${propertiesBody(content)}</main>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const content = document.getElementById('content');
window.addEventListener('message', event => {
    if (event.data && event.data.type === 'content') content.innerHTML = event.data.html;
});
const activate = target => {
    const row = target.closest('[data-target]');
    if (row) return vscode.postMessage({ type: 'reveal', elementId: row.dataset.target });
    const open = target.closest('[data-open]');
    if (open) return vscode.postMessage({ type: 'open', viewId: open.dataset.open });
    const analyze = target.closest('[data-analyze]');
    if (analyze) return vscode.postMessage({ type: 'analyze', elementId: analyze.dataset.analyze });
    const source = target.closest('[data-source]');
    if (source) vscode.postMessage({ type: 'reveal', elementId: source.dataset.source });
};
content.addEventListener('click', event => activate(event.target));
content.addEventListener('keydown', event => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('[data-target]')) {
        event.preventDefault();
        activate(event.target);
    }
});
</script>
</body>
</html>`;
}
