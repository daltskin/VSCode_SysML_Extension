/**
 * Shared state of the document-style diagrams: the workspace model, the
 * settings, and the stylesheets (base, built-in theme, user stylesheet).
 */

import * as vscode from 'vscode';
import type { LspModelProvider } from '../../providers/lspModelProvider';
import { defaultViewKind, setViewKindChoices, type ViewKind } from '../views/viewSpec';
import type { ModelElement } from '../model/modelIndex';
import { LayoutStore } from './layoutStore';
import { WorkspaceModel } from './workspaceModel';
import type { GraphOptions } from '../pipeline';
import { LAYOUT_DIRECTIONS, LAYOUT_SPACINGS, type LayoutDirection, type LayoutSpacing } from '../views/graph';

function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
    return (allowed as readonly string[]).includes(value) ? value as T : fallback;
}

export type DiagramTheme = 'document' | 'omg-spec' | 'dark' | 'auto';

export interface HostSettings {
    readonly theme: DiagramTheme;
    readonly stylesheet: string;
    readonly lineJumps: boolean;
    readonly showInherited: boolean;
    /** How a loop's body is drawn in the Action Flow View. */
    readonly actionBodies: 'graphical' | 'textual';
    /** Grid that dragged nodes snap to, in px; 0 for none. */
    readonly snapGrid: number;
    /** `short`: names in diagrams without their namespaces. */
    readonly qualifiedNames: 'full' | 'short';
    /** Default direction of the layout; a view's own choice (toolbar) wins. */
    readonly layoutDirection: LayoutDirection;
    readonly spacing: LayoutSpacing;
    /** Rows per compartment before an ellipsis row; 0: all. */
    readonly maxCompartmentRows: number;
    readonly wrapLongFlows: boolean;
    readonly packUnconnected: boolean;
    /** Width over height that wrapping and packing aim for. */
    readonly aspectRatio: number;
}

/** `sysml.diagrams.aspectRatio`, kept within what makes sense for a page or a screen. */
export function clampAspectRatio(value: number | undefined): number {
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(4, Math.max(0.25, value)) : 0.7;
}

/** The graph options the settings give (diagram panels, live diagram, exports). */
export function graphOptionsOf(settings: HostSettings): GraphOptions {
    return {
        showInherited: settings.showInherited, maxRows: settings.maxCompartmentRows, actionBodies: settings.actionBodies,
        qualifiedNames: settings.qualifiedNames, direction: settings.layoutDirection, spacing: settings.spacing,
        wrap: settings.wrapLongFlows, pack: settings.packUnconnected, aspectRatio: settings.aspectRatio,
    };
}

export interface DiagramStyles {
    readonly css: readonly string[];
    readonly themeClass: string;
}

/** Workspace state key of the kinds chosen per element ("Show As"). */
const VIEW_KINDS_KEY = 'sysml.diagrams.viewKinds';

export class DiagramHost implements vscode.Disposable {
    readonly model: WorkspaceModel;
    readonly layouts = new LayoutStore();
    private readonly viewKindChanged = new vscode.EventEmitter<string>();
    /** The kind of diagram chosen for an element changed (its id). */
    readonly onDidChangeViewKind = this.viewKindChanged.event;

    constructor(
        readonly extensionUri: vscode.Uri,
        provider: () => LspModelProvider | undefined,
        private readonly output?: vscode.OutputChannel,
        private readonly state?: vscode.Memento,
    ) {
        this.model = new WorkspaceModel(provider);
        setViewKindChoices({ get: elementId => this.viewKinds()[elementId] });
    }

    private viewKinds(): Readonly<Record<string, ViewKind>> {
        return this.state?.get<Record<string, ViewKind>>(VIEW_KINDS_KEY) ?? {};
    }

    /**
     * Show an element's diagram as this kind from now on: in the live
     * diagram, the tree and on drilling down. Its standard kind forgets the choice.
     */
    async chooseViewKind(element: ModelElement, kind: ViewKind): Promise<void> {
        const kinds = { ...this.viewKinds() };
        if (kind === defaultViewKind(element)) delete kinds[element.id];
        else kinds[element.id] = kind;
        await this.state?.update(VIEW_KINDS_KEY, kinds);
        this.viewKindChanged.fire(element.id);
    }

    settings(): HostSettings {
        const config = vscode.workspace.getConfiguration('sysml.diagrams');
        return {
            theme: config.get<DiagramTheme>('theme', 'document'),
            stylesheet: config.get<string>('stylesheet', '').trim(),
            lineJumps: config.get<boolean>('lineJumps', true),
            showInherited: config.get<boolean>('showInheritedFeatures', true),
            actionBodies: config.get<string>('actionBodies', 'graphical') === 'textual' ? 'textual' : 'graphical',
            snapGrid: Math.max(0, config.get<number>('snapGrid', 10)),
            qualifiedNames: config.get<string>('qualifiedNames', 'short') === 'full' ? 'full' : 'short',
            layoutDirection: oneOf(config.get<string>('layoutDirection', 'down'), LAYOUT_DIRECTIONS, 'down'),
            spacing: oneOf(config.get<string>('spacing', 'normal'), LAYOUT_SPACINGS, 'normal'),
            maxCompartmentRows: Math.max(0, Math.floor(config.get<number>('maxCompartmentRows', 0) || 0)),
            wrapLongFlows: config.get<boolean>('wrapLongFlows', false) === true,
            packUnconnected: config.get<boolean>('packUnconnected', true) !== false,
            aspectRatio: clampAspectRatio(config.get<number>('aspectRatio', 0.7)),
        };
    }

    /** The resolved built-in theme name. */
    theme(): Exclude<DiagramTheme, 'auto'> {
        const theme = this.settings().theme;
        if (theme !== 'auto') return theme;
        const kind = vscode.window.activeColorTheme.kind;
        return kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast ? 'dark' : 'document';
    }

    /** Workspace URI of the user stylesheet, if configured. */
    stylesheetUri(): vscode.Uri | undefined {
        const path = this.settings().stylesheet;
        if (!path) return undefined;
        if (/^[a-z][a-z0-9+.-]*:/i.test(path) && !/^[a-z]:[\\/]/i.test(path)) return vscode.Uri.parse(path);
        if (/^([a-z]:)?[\\/]/i.test(path)) return vscode.Uri.file(path);
        const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
        return folder ? vscode.Uri.joinPath(folder, path) : undefined;
    }

    async styles(): Promise<DiagramStyles> {
        const theme = this.theme();
        const read = async (uri: vscode.Uri | undefined): Promise<string> => {
            if (!uri) return '';
            try {
                return new globalThis.TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
            } catch (error) {
                this.log(`Could not read stylesheet ${uri.toString()}: ${error instanceof Error ? error.message : String(error)}`);
                return '';
            }
        };
        const themes = vscode.Uri.joinPath(this.extensionUri, 'media', 'diagram-v2', 'themes');
        const [base, themeCss, user] = await Promise.all([
            read(vscode.Uri.joinPath(themes, 'base.css')),
            read(vscode.Uri.joinPath(themes, `${theme}.css`)),
            read(this.stylesheetUri()),
        ]);
        return { css: [base, themeCss, user], themeClass: `sysml-theme-${theme}` };
    }

    log(message: string): void {
        this.output?.appendLine(`[diagrams] ${message}`);
    }

    dispose(): void {
        setViewKindChoices(undefined);
        this.viewKindChanged.dispose();
        this.model.dispose();
        this.layouts.dispose();
    }
}
