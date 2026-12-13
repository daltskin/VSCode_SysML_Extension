/**
 * Serializes a scene to SVG. Only geometry, notation-defined attributes
 * (dashing) and semantic classes are written; colours, fonts and stroke widths
 * come from the theme stylesheet, which `embedCss` can inline for export.
 */

import type { Scene, SceneItem, SceneText } from '../notation/scene';

export interface SvgOptions {
    /** CSS to embed in a <style> element (for exported, self-contained SVG). */
    readonly embedCss?: string;
    /** Extra classes on the root <svg>, e.g. the theme name. */
    readonly classes?: readonly string[];
    /** Accessible title. */
    readonly title?: string;
}

export function renderSvg(scene: Scene, options: SvgOptions = {}): string {
    const width = Math.ceil(scene.width);
    const height = Math.ceil(scene.height);
    const parts: string[] = [];
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" class="${['sysml-diagram', ...options.classes ?? []].join(' ')}" `
        + `width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">`);
    if (options.title) parts.push(`<title>${escapeText(options.title)}</title>`);
    if (options.embedCss) parts.push(`<style>${escapeCss(options.embedCss)}</style>`);
    parts.push(`<rect class="sysml-canvas" x="0" y="0" width="${width}" height="${height}"/>`);
    for (const item of scene.items) write(item, parts);
    parts.push('</svg>');
    return parts.join('');
}

function write(item: SceneItem, out: string[]): void {
    switch (item.type) {
        case 'g': {
            const attrs = Object.entries(item.attrs).map(([key, value]) => ` ${key}="${escapeAttr(value)}"`).join('');
            out.push(`<g class="${item.classes.join(' ')}"${attrs}>`);
            for (const child of item.items) write(child, out);
            out.push('</g>');
            return;
        }
        case 'rect':
            out.push(`<rect class="${item.classes.join(' ')}" x="${n(item.x)}" y="${n(item.y)}" width="${n(item.width)}" height="${n(item.height)}"`
                + `${item.rx ? ` rx="${n(item.rx)}" ry="${n(item.rx)}"` : ''}${item.dash ? ` stroke-dasharray="${item.dash}"` : ''}/>`);
            return;
        case 'path':
            out.push(`<path class="${item.classes.join(' ')}" d="${item.d}"${item.dash ? ` stroke-dasharray="${item.dash}"` : ''}/>`);
            return;
        case 'circle':
            out.push(`<circle class="${item.classes.join(' ')}" cx="${n(item.cx)}" cy="${n(item.cy)}" r="${n(item.r)}"/>`);
            return;
        case 'text':
            out.push(textElement(item));
            return;
    }
}

function textElement(item: SceneText): string {
    const spans = item.segments.map(segment => {
        const cls = segment.kind === 'plain' ? '' : ` class="sysml-text-${segment.kind}"`;
        return `<tspan${cls}>${escapeText(segment.text)}</tspan>`;
    }).join('');
    const rotate = item.rotate ? ` transform="rotate(${n(item.rotate)} ${n(item.x)} ${n(item.y)})"` : '';
    return `<text class="${item.classes.join(' ')}" x="${n(item.x)}" y="${n(item.y)}" text-anchor="${item.anchor}"${rotate} xml:space="preserve">${spans}</text>`;
}

function n(value: number): string {
    return (Math.round(value * 100) / 100).toString();
}

function escapeText(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(value: string): string {
    return escapeText(value).replace(/"/g, '&quot;');
}

/** Keep CSS from closing the <style> element. */
function escapeCss(css: string): string {
    return css.replace(/<\/style/gi, '<\\/style');
}
