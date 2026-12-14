import MarkdownIt from 'markdown-it';
import * as vscode from 'vscode';
import { LspModelProvider } from '../providers/lspModelProvider';
import { checkCancelled, checkFileBudgets, internalSafetyLimits, withModelProgress } from '../resourceLimits';
import { telemetry } from '../telemetry';
import type { DiagramGraph } from '../diagram/views/graph';
import { parseFence, resolveModelUri } from './fenceParser';
import { configuredQualifiedNames } from './markdownItPlugin';
import { markdownGraph } from './markdownView';
import { assertSafeOutputPath, openPreviewModel } from './modelAccess';
import { SvgRenderer } from '../diagram/host/svgRenderer';

export interface ExportFence {
    readonly content: string;
    readonly startLine: number;
    readonly endLine: number;
}

/** Locate actual fenced blocks, including list and blockquote containers. */
export function findExportFences(source: string): ExportFence[] {
    return new MarkdownIt().parse(source, {}).flatMap(token =>
        token.type === 'fence' && token.info.trim() === 'sysmlv2-view' && token.map
            ? [{ content: token.content, startLine: token.map[0], endLine: token.map[1] }] : [],
    );
}

/** Replace exported fences while preserving every other line of the source document. */
export function replaceExportFences(
    source: string,
    fences: readonly ExportFence[],
    imagePaths: readonly string[],
): string {
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const lines = source.split(/\r?\n/);
    for (let index = fences.length - 1; index >= 0; index--) {
        const fence = fences[index];
        const opening = lines[fence.startLine];
        const marker = /`{3,}|~{3,}/.exec(opening);
        const prefix = marker ? opening.slice(0, marker.index) : '';
        lines.splice(fence.startLine, fence.endLine - fence.startLine,
            `${prefix}![SysML diagram ${index + 1}](<${imagePaths[index]}>)`);
    }
    return lines.join(newline);
}

/**
 * Export fences as SVG files beside a copy of the Markdown document, drawn
 * like the preview: the document-style renderer and the document theme, with
 * the stylesheets embedded in each SVG.
 */
export function registerMarkdownExport(
    context: vscode.ExtensionContext,
    getProvider: () => LspModelProvider,
    ready: () => Promise<void>,
): void {
    context.subscriptions.push(vscode.commands.registerCommand('sysml.exportMarkdownDiagrams', async () => {
        const started = Date.now();
        const document = vscode.window.activeTextEditor?.document;
        if (!document || document.languageId !== 'markdown') {
            telemetry?.operation('markdown', 'export', 'rejected', Date.now() - started);
            void vscode.window.showErrorMessage('Open a Markdown document containing sysmlv2-view fences.');
            return;
        }
        let renderer: SvgRenderer | undefined;
        try {
            const source = document.getText();
            const fences = findExportFences(source);
            if (!fences.length) throw new Error('No sysmlv2-view fences found.');
            const stem = (document.uri.path.split('/').pop() ?? 'model').replace(/\.md$/i, '');
            const target = await vscode.window.showSaveDialog({
                defaultUri: vscode.Uri.joinPath(document.uri, '..', `${stem}.export.md`),
                filters: { Markdown: ['md'] }, title: 'Export Markdown with SVG diagrams',
            });
            if (!target) {
                telemetry?.operation('markdown', 'export', 'cancelled', Date.now() - started);
                return;
            }
            await withModelProgress('Exporting SysML diagrams', async (progress, cancellation) => {
                if (target.toString() === document.uri.toString()) throw new Error('Choose a different file to preserve the source Markdown.');
                await assertSafeOutputPath(target);
                const roots = vscode.workspace.workspaceFolders?.map(folder => folder.uri) ?? [];
                const models = new Map<string, Awaited<ReturnType<LspModelProvider['getModel']>>>();
                const graphs: DiagramGraph[] = [];
                await ready();
                const modelUris = fences.map(block => resolveModelUri(parseFence(block.content).model, document.uri, roots));
                await checkFileBudgets([...new Map(modelUris.map(uri => [uri.toString(), uri])).values()], cancellation);
                for (const block of fences) {
                    checkCancelled(cancellation);
                    const fence = parseFence(block.content);
                    const uri = resolveModelUri(fence.model, document.uri, roots);
                    await openPreviewModel(uri);
                    let model = models.get(uri.toString());
                    if (!model) {
                        progress.report({ message: vscode.workspace.asRelativePath(uri) });
                        model = await getProvider().getModel(uri.toString(), undefined, cancellation);
                        models.set(uri.toString(), model);
                    }
                    graphs.push(markdownGraph(model, uri.toString(), fence.view, { qualifiedNames: configuredQualifiedNames() }).graph);
                }
                const imageFolderName = `${(target.path.split('/').pop() ?? 'model').replace(/\.md$/i, '')}.diagrams`;
                const folder = vscode.Uri.joinPath(target, '..', imageFolderName);
                await assertSafeOutputPath(folder);
                await vscode.workspace.fs.createDirectory(folder);
                renderer = new SvgRenderer(context.extensionUri, internalSafetyLimits.exportTimeoutMs, undefined, 'SysML Markdown Export');
                const active = renderer;
                const cancelled = cancellation.onCancellationRequested(() => active.dispose());
                const imagePaths: string[] = [];
                try {
                    for (let index = 0; index < graphs.length; index++) {
                        checkCancelled(cancellation);
                        progress.report({ message: `Diagram ${index + 1} of ${graphs.length}` });
                        const svg = await active.render(graphs[index]);
                        checkCancelled(cancellation);
                        const name = `diagram-${index + 1}.svg`;
                        const imageUri = vscode.Uri.joinPath(folder, name);
                        await assertSafeOutputPath(imageUri);
                        await vscode.workspace.fs.writeFile(imageUri, new globalThis.TextEncoder().encode(svg));
                        imagePaths.push(`${encodeURIComponent(imageFolderName)}/${name}`);
                    }
                } finally { cancelled.dispose(); }
                checkCancelled(cancellation);
                await assertSafeOutputPath(target);
                await vscode.workspace.fs.writeFile(target,
                    new globalThis.TextEncoder().encode(replaceExportFences(source, fences, imagePaths)));
                await vscode.window.showTextDocument(target);
            });
            telemetry?.operation('markdown', 'export', 'success', Date.now() - started);
        } catch (error) {
            telemetry?.operation('markdown', 'export', error instanceof vscode.CancellationError
                ? 'cancelled' : 'failure', Date.now() - started);
            if (!(error instanceof vscode.CancellationError)) {
                void vscode.window.showErrorMessage(`SysML Markdown export: ${error instanceof Error ? error.message : String(error)}`);
            }
        } finally { renderer?.dispose(); }
    }));
}
