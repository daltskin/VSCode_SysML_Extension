/**
 * Measures text with a canvas, using the font the active stylesheets give
 * each line role and segment kind. A hidden probe <svg class="sysml-diagram">
 * carries the same classes as the rendered text, so theme changes (font,
 * size, bold keywords) are reflected in node sizes.
 */

import type { LineRole, SegmentKind, TextMeasurer } from '../notation/text';

interface FontInfo {
    readonly font: string;
    readonly size: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export class CanvasMeasurer implements TextMeasurer {
    private readonly context: CanvasRenderingContext2D;
    private readonly fonts = new Map<string, FontInfo>();

    constructor(private readonly probe: SVGSVGElement) {
        const context = document.createElement('canvas').getContext('2d');
        if (!context) throw new Error('Canvas 2D context unavailable');
        this.context = context;
    }

    width(text: string, role: LineRole, kind: SegmentKind): number {
        this.context.font = this.fontFor(role, kind).font;
        return this.context.measureText(text).width;
    }

    lineHeight(role: LineRole): number {
        return Math.round(this.fontFor(role, 'plain').size * 1.35);
    }

    private fontFor(role: LineRole, kind: SegmentKind): FontInfo {
        const key = `${role}|${kind}`;
        const cached = this.fonts.get(key);
        if (cached) return cached;
        const textElement = document.createElementNS(SVG_NS, 'text');
        textElement.setAttribute('class', `sysml-line sysml-line--${role}`);
        const span = document.createElementNS(SVG_NS, 'tspan');
        if (kind !== 'plain') span.setAttribute('class', `sysml-text-${kind}`);
        span.textContent = 'M';
        textElement.appendChild(span);
        this.probe.appendChild(textElement);
        const style = getComputedStyle(span);
        const info = {
            font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
            size: Number.parseFloat(style.fontSize) || 12,
        };
        textElement.remove();
        this.fonts.set(key, info);
        return info;
    }
}
