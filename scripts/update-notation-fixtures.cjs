#!/usr/bin/env node
'use strict';
/**
 * Regenerates the captured language-server output for the notation
 * conformance fixtures, so the conformance tests run without a server.
 *
 * For every src/test/fixtures/notation/*.sysml this writes a sibling
 * <name>.lsp.json holding the `sysml/model` result (all scopes, minus the
 * timing-dependent `stats`). Each fixture gets its own server session with an
 * empty workspace, so fixtures never resolve names against each other.
 *
 * Usage: node scripts/update-notation-fixtures.cjs [name-filter] [--dir <fixtures subfolder>]
 * (the subfolder of src/test/fixtures, default notation).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startLspSession } = require('./lib/lspSession.cjs');

const dirFlag = process.argv.indexOf('--dir');
const FIXTURE_DIR = path.resolve(__dirname, '..', 'src', 'test', 'fixtures', dirFlag > 0 ? process.argv[dirFlag + 1] : 'notation');
const ARGS = dirFlag > 0 ? process.argv.filter((_, i) => i !== dirFlag && i !== dirFlag + 1) : process.argv;

async function capture(file, emptyRoot) {
    const session = await startLspSession(emptyRoot);
    try {
        const model = await session.model(file);
        delete model.stats;
        return model;
    } finally {
        await session.close();
    }
}

async function main() {
    const filter = ARGS[2] ?? '';
    const files = fs.readdirSync(FIXTURE_DIR)
        .filter(name => name.endsWith('.sysml') && name.includes(filter))
        .sort();
    if (!files.length) {
        console.error(`No fixtures match "${filter}" in ${FIXTURE_DIR}`);
        process.exit(1);
    }
    const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sysml-fixtures-'));
    let problems = 0;
    try {
        for (const name of files) {
            const model = await capture(path.join(FIXTURE_DIR, name), emptyRoot);
            const errors = (model.diagnostics ?? []).filter(d => (d.severity ?? 1) === 1);
            fs.writeFileSync(path.join(FIXTURE_DIR, `${name}.lsp.json`), `${JSON.stringify(model, null, 1)}\n`);
            const flag = errors.length ? `  ${errors.length} error(s): ${errors.map(e => e.message).join('; ')}` : '';
            if (errors.length) problems++;
            console.log(`${name}${flag}`);
        }
    } finally {
        fs.rmSync(emptyRoot, { recursive: true, force: true });
    }
    console.log(`\n${files.length} fixture(s) captured${problems ? `, ${problems} with errors` : ''}.`);
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
