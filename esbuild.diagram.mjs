// @ts-check
/**
 * Webview bundle for the document-style diagrams: `media/diagram-v2/renderer.js`.
 * ELK is not bundled; the webview loads the vendored `media/vendor/elk.bundled.js`.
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
    entryPoints: ['src/diagram/webview/main.browser.ts'],
    outfile: 'media/diagram-v2/renderer.js',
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
