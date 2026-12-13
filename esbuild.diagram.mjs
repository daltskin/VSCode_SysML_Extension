// @ts-check
/**
 * Browser bundles for the document-style diagrams: the diagram webview
 * (`media/diagram-v2/renderer.js`) and the Markdown preview script
 * (`media/diagram-v2/markdown.js`), and Impact Analysis
 * (`media/diagram-v2/analysis.js`). ELK is not bundled; both load the
 * vendored `media/vendor/elk.bundled.js`.
 */
import * as esbuild from 'esbuild';

const isProduction = process.argv.includes('--production');
const isWatch = process.argv.includes('--watch');

/** @type {esbuild.BuildOptions} */
const config = {
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    entryPoints: [
        { in: 'src/diagram/webview/main.browser.ts', out: 'renderer' },
        { in: 'src/diagram/webview/markdown.browser.ts', out: 'markdown' },
        // Impact Analysis draws its answers with the same pipeline.
        { in: 'src/architecture/webview/analysis.browser.ts', out: 'analysis' },
    ],
    outdir: 'media/diagram-v2',
    sourcemap: !isProduction,
    minify: isProduction,
    logLevel: 'warning',
};

if (isWatch) {
    const context = await esbuild.context(config);
    await context.watch();
} else {
    await esbuild.build(config);
}
