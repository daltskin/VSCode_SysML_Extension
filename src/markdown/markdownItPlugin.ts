import MarkdownIt from 'markdown-it';
import * as vscode from 'vscode';
import { SysMLModelResult } from '../providers/sysmlModelTypes';
import { checkLimit, checkModelLimits, internalSafetyLimits, textBytes } from '../resourceLimits';
import { DiagramCache } from './diagramCache';
import { escapeHtml, parseFence, resolveModelUri, type DiagramFence } from './fenceParser';
import { markdownGraph, type MarkdownGraphOptions } from './markdownView';
import { LAYOUT_DIRECTIONS, LAYOUT_SPACINGS } from '../diagram/views/graph';
import { clampAspectRatio } from '../diagram/host/diagramHost';

type MarkdownRenderer = InstanceType<typeof MarkdownIt>;

export const MAX_MODEL_BYTES = internalSafetyLimits.previewBytes;
export const MAX_DIAGRAM_ELEMENTS = internalSafetyLimits.previewElements;

/**
 * The diagram settings that shape a Markdown diagram (`sysml.diagrams.*`), with a
 * fence's own `direction` and `spacing` over them.
 */
export function markdownGraphOptions(fence: Pick<DiagramFence, 'direction' | 'spacing' | 'wrap' | 'pack'> = {}): MarkdownGraphOptions {
    const config = vscode.workspace.getConfiguration('sysml.diagrams');
    const pick = <T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T =>
        value !== undefined && (allowed as readonly string[]).includes(value) ? value as T : fallback;
    return {
        qualifiedNames: config.get<string>('qualifiedNames', 'short') === 'full' ? 'full' : 'short',
        direction: pick(fence.direction ?? config.get<string>('layoutDirection', 'down'), LAYOUT_DIRECTIONS, 'down'),
        spacing: pick(fence.spacing ?? config.get<string>('spacing', 'normal'), LAYOUT_SPACINGS, 'normal'),
        maxRows: Math.max(0, Math.floor(config.get<number>('maxCompartmentRows', 0) || 0)),
        wrap: fence.wrap !== undefined ? fence.wrap === 'true' : config.get<boolean>('wrapLongFlows', false) === true,
        pack: fence.pack !== undefined ? fence.pack === 'true' : config.get<boolean>('packUnconnected', true) !== false,
        aspectRatio: clampAspectRatio(config.get<number>('aspectRatio', 0.7)),
    };
}

/**
 * Install the synchronous fence renderer without taking over other Markdown
 * fences. A fence becomes a figure holding its diagram graph; the preview
 * script (src/diagram/webview/markdown.browser.ts) lays it out and draws it.
 */
export function installMarkdownPlugin(
    markdown: MarkdownRenderer,
    cache: DiagramCache<SysMLModelResult>,
): MarkdownRenderer {
    const original = markdown.renderer.rules.fence;
    markdown.renderer.rules.fence = (tokens, index, options, environment, renderer) => {
        const token = tokens[index];
        if (token.info.trim() !== 'sysmlv2-view') {
            return original ? original(tokens, index, options, environment, renderer)
                : renderer.renderToken(tokens, index, options);
        }
        try {
            if (!environment?.currentDocument) throw new Error('Save the Markdown file in a workspace first.');
            const source = typeof environment.currentDocument === 'string'
                ? vscode.Uri.parse(environment.currentDocument) : environment.currentDocument as vscode.Uri;
            const fence = parseFence(token.content);
            const uri = resolveModelUri(fence.model, source,
                vscode.workspace.workspaceFolders?.map(folder => folder.uri) ?? []);
            const version = vscode.workspace.textDocuments.find(document =>
                document.uri.toString() === uri.toString())?.version ?? -1;
            const entry = cache.lookup(uri.toString(), version, source.toString());
            if (entry.state === 'error') throw new Error(entry.error);
            if (!entry.value) return '<div class="sysml-md sysml-md-loading" role="status">Loading SysML diagram...</div>';
            checkModelLimits(entry.value, { maxElements: MAX_DIAGRAM_ELEMENTS });
            const { graph, title } = markdownGraph(entry.value, uri.toString(), fence.view, markdownGraphOptions(fence));
            const payload = JSON.stringify(graph);
            checkLimit(textBytes(payload), MAX_MODEL_BYTES, 'previewBytes');
            return `<div class="sysml-md" role="figure" aria-label="${escapeHtml(title)}" data-graph="${escapeHtml(payload)}"></div>`;
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Unable to render SysML diagram.';
            return `<div class="sysml-md sysml-md-error" role="alert">${escapeHtml(message)}</div>`;
        }
    };
    return markdown;
}
