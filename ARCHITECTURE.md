# SysML v2.0 Extension Architecture

## Overview

A VS Code extension for code-first SysML v2 modelling with standard-conforming, CSS-styled diagrams. All language intelligence (parsing, diagnostics, completions, hover, go-to-definition, formatting, etc.) is provided by a fork of the **[sysml-v2-lsp](https://github.com/anwestm/sysml-v2-lsp)** language server via the Language Server Protocol. The extension adds diagrams, the SysML side bar and analysis panels on top, from the model the server returns for a custom `sysml/model` request.

## High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                       VS Code Extension Host                        │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│  ┌──────────────┐          ┌──────────────────────────────────────┐ │
│  │ extension.ts │─────────>│          LSP Client                  │ │
│  │   (entry)    │          │   (vscode-languageclient)            │ │
│  └──────┬───────┘          └──────────────┬───────────────────────┘ │
│         │                                 │  IPC                    │
│         │                                 v                         │
│         │                  ┌──────────────────────────────────────┐ │
│         │                  │     sysml-v2-lsp Language Server     │ │
│         │                  │  (separate Node.js process)          │ │
│         │                  │                                      │ │
│         │                  │  * ANTLR4 parser (worker thread)     │ │
│         │                  │  * Symbol table & model provider     │ │
│         │                  │  * Diagnostics & keyword typos       │ │
│         │                  │  * Completions / signature help      │ │
│         │                  │  * Hover / go-to-def / references    │ │
│         │                  │  * Semantic tokens / CodeLens        │ │
│         │                  │  * Rename / linked editing           │ │
│         │                  │  * Inlay hints / document links      │ │
│         │                  │  * Type & call hierarchy             │ │
│         │                  │  * Formatting / folding / selection  │ │
│         │                  │  * Workspace symbols                 │ │
│         │                  │  * Standard library resolution       │ │
│         │                  │  * Custom sysml/model request        │ │
│         │                  └──────────────────────────────────────┘ │
│         │                                                           │
│         │                                                           │
│  ┌──────┴──────────────────────────────────────────────────────┐    │
│  │                    Extension Features                       │    │
│  │                                                             │    │
│  │  ┌────────────┐  ┌───────────────┐  ┌────────────────────┐  │    │
│  │  │ SysML side │  │  LSP Model    │  │ Analysis panels    │  │    │
│  │  │ bar: Model,│  │  Provider     │  │ Workbench, Arch.   │  │    │
│  │  │ Diagrams,  │  │               │  │ Explorer, Metrics  │  │    │
│  │  │ Properties │  │               │  │                    │  │    │
│  │  └────────────┘  └───────────────┘  └────────────────────┘  │    │
│  └─────────────────────────────────────────────────────────────┘    │
│                                                                     │
│  ┌────────────────────────────────────────────────────────────────┐ │
│  │          Diagram panels (Webview, one per view)                │ │
│  │  ┌─────────┬─────────────────┬─────────────┬────────────────┐  │ │
│  │  │ General │ Interconnection │ Action Flow │State Transition│  │ │
│  │  └─────────┴─────────────────┴─────────────┴────────────────┘  │ │
│  │   view builders -> ELK layout -> notation scene -> SVG + CSS   │ │
│  └────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────┘
```

## Core Components

### 1. LSP Client (`src/lsp/`)

- Starts the **sysml-v2-lsp** language server and provides all language intelligence: diagnostics, completions, hover, go-to-definition, references, rename, formatting, code actions, semantic tokens, CodeLens, inlay hints, type/call hierarchy, document symbols, folding ranges, selection ranges, workspace symbols
- The server module is shipped as the `sysml-v2-lsp` npm dependency
- Custom `sysml/model` request returns parsed model data for the diagrams, the Model view and the panels
- Supports `sysml.restartServer` command for development
- **Dual-platform transport** — the concrete client is selected at build time by a platform-specific factory so the same feature code runs on desktop and web:
  - `createClient.ts` (desktop) — launches the server as a **Node.js child process** over IPC using `vscode-languageclient/node`
  - `createClient.browser.ts` (web) — launches the server as a **Web Worker** using `vscode-languageclient/browser`, with the SysML standard library bundled into the worker (no Node.js, no filesystem). A `sysml-stdlib:` content provider serves library files on demand via a `sysml/libraryContent` request
  - `client.ts` programs against the platform-neutral `BaseLanguageClient`; esbuild swaps `createClient` for `createClient.browser` in the web bundle

### 2. LSP Model Provider (`src/providers/`)

- `lspModelProvider.ts` — sends `sysml/model` requests to the LSP server
- `sysmlModelTypes.ts` — shared type definitions for model data (elements, relationships, stats)
- Converts LSP model responses into the data structures the diagrams and panels use

### 3. Diagrams (`src/diagram/`)

- The pipeline: `model/` indexes the `sysml/model` answer, `views/` builds the graph of a view (which
  nodes, edges and compartments the standard view shows), `layout/` lays it out with ELK and applies the
  positions placed by hand, `notation/` turns it into a scene with the shapes, labels and markers of the
  specification, and `render/` writes SVG that the CSS themes in `media/diagram-v2/themes/` style.
- `host/` runs in the extension host: one `DiagramPanel` per view, the live diagram, the Diagrams tree,
  the Properties view, the layout files (`*.sysml.layout.json`) and SVG export.
- `webview/` runs in the panel, bundled by `esbuild.diagram.mjs`: it measures text with the fonts the
  CSS gives, lays out with ELK, renders, and handles pan, zoom, dragging and export.
- See [`src/diagram/README.md`](src/diagram/README.md) for the notation, styling and tests.

### 4. Model view (`src/explorer/`)

- `modelExplorerProvider.ts` — the Model tree of the SysML side bar, grouped by file or by package
- Uses the `sysml/model` request with `['elements', 'relationships']` scope
- Supports refresh, navigation to source and opening an element's diagram

### 5. Analysis panels (`src/panels/`)

- `modelWorkbenchPanel.ts` — requirement and element tables, relationship editing and traceability matrices
- `architectureExplorerPanel.ts` — Impact Analysis: impact and trace questions over the model graph (`src/architecture/`), answers drawn with the diagram pipeline (`analysisDiagram.ts`, webview `architecture/webview/analysis.browser.ts`)
- `modelSource.ts` — the model the diagrams use (`WorkspaceModel`), shared by Impact Analysis and the Model Workbench
- `modelDashboardPanel.ts` — Model Metrics: element counts, coverage, complexity and server timing
- All three link the shared stylesheet `media/ui/sysml-ui.css`, built on the same tokens as the diagram themes

### 6. Markdown (`src/markdown/`)

- A `markdown-it` plugin renders `sysmlv2-view` fences in the built-in preview with the diagram renderer
  (`media/diagram-v2/markdown.js`), and **Export Markdown Diagrams to SVG** writes them as files

## Data Flow

```
 .sysml File
      │
      v
┌───────────┐    ┌──────────────────────────┐    ┌───────────────┐
│  TextDoc  │--->│   sysml-v2-lsp Server    │--->│ LSP Responses │
│           │    │                          │    │               │
│           │    │  ANTLR4 parse (worker)   │    │ diagnostics,  │
│           │    │  Symbol table build      │    │ completions,  │
│           │    │  Library resolution      │    │ model data    │
└───────────┘    └──────────────────────────┘    └───────┬───────┘
                                                         │
                         ┌───────────────────────────────┤
                         │                               │
                         v                               v
                  ┌─────────────┐              ┌───────────────┐
                  │ Model view, │              │ Diagram panels│
                  │ Properties  │              │ and Markdown  │
                  └─────────────┘              └───────────────┘
```

## Key Dependencies

| Dependency              | Purpose                           |
| ----------------------- | --------------------------------- |
| `sysml-v2-lsp`          | Language server (LSP)             |
| `vscode-languageclient` | VS Code LSP client library        |
| `elkjs`                 | ELK layout of diagrams (vendored to `media/vendor`) |
| `markdown-it`           | Diagrams in the Markdown preview                    |
| `esbuild`               | Diagram webview bundle and web build                |

## Module Structure

```
src/
├── extension.ts          # Entry point, command registration
├── lsp/
│   ├── client.ts                # Platform-neutral LSP client wiring
│   ├── createClient.ts          # Desktop factory (Node child process, IPC)
│   ├── createClient.browser.ts  # Web factory (Web Worker, bundled stdlib)
│   └── server-launcher.cjs      # Desktop server process entry point
├── providers/
│   ├── lspModelProvider.ts  # sysml/model request handler
│   └── sysmlModelTypes.ts   # Shared model type definitions
├── diagram/
│   ├── model/ views/ layout/    # Model index, view graphs, ELK layout and placed positions
│   ├── notation/ render/        # Specification notation and SVG
│   ├── host/                    # Panels, live diagram, Diagrams tree, Properties, export
│   └── webview/                 # Browser side of the diagram panels and Markdown preview
├── explorer/
│   └── modelExplorerProvider.ts # Model view
├── panels/                      # Model Workbench, Impact Analysis, Model Metrics
├── architecture/                # Impact Analysis graph, questions and drawing
├── modelEditing/                # Workbench source edits
├── markdown/                    # Markdown preview plugin and SVG export
├── types/
│   └── sysml-v2-lsp.d.ts       # Type declarations for LSP package
├── web/
│   └── test/suite/             # Browser integration tests (@vscode/test-web)
└── test/
    └── *.test.ts                # Unit and integration tests
```

## Build Targets

The extension ships two builds from a single codebase:

| Target  | Entry (`package.json`)             | Built by          | Output      | Server runtime                |
| ------- | ---------------------------------- | ----------------- | ----------- | ----------------------------- |
| Desktop | `main: ./out/extension.js`         | `tsc -p ./`       | `out/`      | Node.js child process         |
| Web     | `browser: ./dist/web/extension.js` | `esbuild.web.mjs` | `dist/web/` | Web Worker (`sysmlServer.js`) |

- `esbuild.web.mjs` bundles `src/extension.ts` to `dist/web/extension.js`, swaps the LSP client factory for its browser variant, and copies the `sysml-v2-lsp` browser server bundle to `dist/web/sysmlServer.js`. A `--tests` flag additionally bundles the browser test suite.
- `vscode:prepublish` runs both builds so the `.vsix` works as a desktop **and** web extension (vscode.dev / github.dev).
- The MCP server and other Node-only features are guarded to the desktop host.

## Extension Activation

1. Triggered by `onLanguage:sysml` or command invocation
2. Starts the **sysml-v2-lsp** language server — as a Node child process (desktop) or a Web Worker (web) — handling all language features
3. Registers the SysML side bar (Model, Diagrams, Properties), the diagram commands and the analysis panels
4. Sets up file watchers and document change handlers for model updates

## Webview Communication

A diagram panel and its webview exchange typed messages (`src/diagram/protocol.ts`):

```
  Extension Host                         Webview (Browser)
        │                                       │
        │──── styles { css, themeClass } ──────>│
        │──── render { graph, settings,  ──────>│  measure, lay out, draw
        │              positions }              │
        │──── reveal { elementIds } ───────────>│
        │                                       │
        │<─── openElement / drillDown ──────────│  click, double-click
        │<─── savePositions { positions } ──────│  nodes dragged
        │<─── exported { format, data } ────────│
```

Messages are serialized JSON passed via `postMessage()`.
