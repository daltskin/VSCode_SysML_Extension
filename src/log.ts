import type * as vscode from 'vscode';

/**
 * The extension's log, written to the "SysML" output channel.
 *
 * The channel is handed over once, at activation ({@link initLog}); before that, and in unit tests,
 * {@link log} does nothing. Modules import this instead of reaching back into `extension.ts`.
 */
let channel: vscode.OutputChannel | undefined;

/** Called once at activation with the extension's output channel. */
export function initLog(output: vscode.OutputChannel): void {
    channel = output;
}

/** Append one line to the SysML output channel, if it exists yet. */
export function log(message: string): void {
    channel?.appendLine(message);
}
