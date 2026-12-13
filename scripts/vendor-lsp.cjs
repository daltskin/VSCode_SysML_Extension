#!/usr/bin/env node
/**
 * Builds the language server from the fork (anwestm/sysml-v2-lsp, by default
 * checked out next to this repository) and vendors its npm package into
 * vendor/, so the extension installs it from there:
 *
 *   node scripts/vendor-lsp.cjs [path-to-sysml-v2-lsp]
 *
 * Steps: build the server bundles for production (the parser sources are
 * checked in, so the grammar is not regenerated), pack them, replace the
 * previous package in vendor/, point the `sysml-v2-lsp` dependency at the new
 * one and install it. `npm pack` runs without lifecycle scripts: the fork's
 * `prepare` would rebuild for development and regenerate the parser.
 */
'use strict';

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const fork = path.resolve(process.argv[2] ?? path.join(root, '..', 'sysml-v2-lsp'));
const vendor = path.join(root, 'vendor');

function run(command, cwd) {
    console.log(`> ${command}  (${path.relative(root, cwd) || '.'})`);
    execSync(command, { cwd, stdio: 'inherit' });
}

if (!fs.existsSync(path.join(fork, 'package.json'))) {
    console.error(`No sysml-v2-lsp checkout at ${fork}`);
    process.exit(1);
}

run('npm run bundle-library', fork);
run('npm run compile', fork);
run('node esbuild.mjs --production', fork);

fs.mkdirSync(vendor, { recursive: true });
const previous = fs.readdirSync(vendor).filter(name => /^sysml-v2-lsp-.*\.tgz$/.test(name));
const packed = execSync(`npm pack --silent --ignore-scripts --pack-destination "${vendor}"`, { cwd: fork, encoding: 'utf8' })
    .trim().split(/\r?\n/).pop();
for (const name of previous) {
    if (name !== packed) fs.rmSync(path.join(vendor, name));
}

const manifestPath = path.join(root, 'package.json');
const manifestText = fs.readFileSync(manifestPath, 'utf8');
const eol = manifestText.includes('\r\n') ? '\r\n' : '\n';
const manifest = JSON.parse(manifestText);
manifest.dependencies['sysml-v2-lsp'] = `file:vendor/${packed}`;
fs.writeFileSync(manifestPath, (JSON.stringify(manifest, null, 2) + '\n').replace(/\n/g, eol));

run('npm install --no-audit --no-fund', root);
console.log(`Vendored vendor/${packed}`);
