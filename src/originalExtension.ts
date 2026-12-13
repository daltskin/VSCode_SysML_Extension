/**
 * This build is a fork with its own extension id (anwestm.sysml-v2-support).
 * It contributes the same commands, views, settings and `sysml` language as
 * the original JamieD.sysml-v2-support, so the two cannot run side by side:
 * the second to activate would fail to register its commands, and both would
 * start a language server. When the original is enabled, this one stays idle
 * and says so.
 */
import * as vscode from 'vscode';

export const ORIGINAL_EXTENSION_ID = 'JamieD.sysml-v2-support';

/** The original extension, when it is installed and enabled next to this one. */
export function enabledOriginal(context: vscode.ExtensionContext): vscode.Extension<unknown> | undefined {
    const original = vscode.extensions.getExtension(ORIGINAL_EXTENSION_ID);
    return original && original.id.toLowerCase() !== context.extension.id.toLowerCase() ? original : undefined;
}

/** Tell the user that this extension stays off while the original is enabled. */
export async function warnAboutOriginal(original: vscode.Extension<unknown>): Promise<void> {
    const version = (original.packageJSON as { version?: string } | undefined)?.version;
    const show = 'Show Original Extension';
    const choice = await vscode.window.showWarningMessage(
        `SysML v2 (anwestm) is not started: the original SysML v2.0 Language Support${version ? ` ${version}` : ''} `
        + '(JamieD.sysml-v2-support) is enabled and uses the same commands and language. '
        + 'Disable or uninstall it and reload the window to use this version.',
        show,
    );
    if (choice === show) await vscode.commands.executeCommand('extension.open', original.id);
}
