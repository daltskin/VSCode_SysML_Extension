# Changelog

## [Unreleased]

### Changed

- Internal: logging goes through a small `src/log.ts` module, and the language client and Model Explorer no longer
  load `extension.ts` at run time. No change in behaviour.
- Internal: no import cycles in `src/diagram`. `scene.ts` moved to `render/`, `shortNames.ts` to `views/`, `graph.ts` to
  a new `core/`, and `Box`/`Point` to `layout/geometry.ts`. No change in behaviour.

## [0.67.0]

### Added

- Layout direction: `sysml.diagrams.layoutDirection` (`down`, the default, `right`, `auto`) and a direction list in the diagram
  toolbar that gives one view its own direction, kept in its layout file. Top to bottom makes narrow diagrams that fit
  a document page; ports stay on the left and right of their boxes in every direction. Changing a view's direction
  lets go of what was placed by hand in it (Undo brings it back); Reset Layout keeps the direction.
  Diagrams of every kind are now laid out top to bottom by default; `auto` brings back left to right for action
  flows, state machines and interconnections.
- `sysml.diagrams.spacing` (`compact`, `normal`, `spacious`): room between boxes and layers.
- `sysml.diagrams.maxCompartmentRows`: rows per compartment before a `…` row.
- `sysml.diagrams.wrapLongFlows` (off by default): long chains are broken into rows or columns, like text on a page.
- `sysml.diagrams.packUnconnected` (on by default): boxes not connected to each other are packed in rows instead of
  one long row, in each box whose contents have no lines crossing its border.
- `sysml.diagrams.aspectRatio` (0.7, an A4 page in portrait): the shape wrapping and packing aim for.
- `sysmlv2-view` Markdown fences take `direction:`, `spacing:`, `wrap:` and `pack:`.

### Fixed

- A line between two ports a fraction of a pixel apart is drawn straight, not slightly slanted.
- An element declared in more than one file (a package split over files, or a model file open from outside the
  workspace beside its copy in it) is found at the cursor in every file that declares it. Before, only its first
  declaration counted, so in the other files the live diagram showed an unrelated view, "Create View" was not
  offered, and diagrams did not follow the cursor.

## [0.66.0]

### Added

- `sysml.diagrams.qualifiedNames` (default `short`): diagrams draw names without their namespaces, so
  `Library::Powertrain::Engine` is drawn as `Engine` in name compartments, typings, specializations,
  compartment rows, port and edge labels. Diagrams of deeply nested packages stay compact. `full` brings back
  the qualified names of Table 4. Applies to diagram panels, SVG/PNG export and Markdown previews; a view
  frame's expose clauses stay qualified.

## [0.65.2]

### Changed

- Runs in VS Code 1.91 and later (was 1.125). The SysML MCP server for chat agents is offered from VS Code
  1.101, where the MCP API arrived; everything else works from 1.91. `SYSML_TEST_VSCODE_VERSION` runs the
  integration tests in a given VS Code version.

## [0.65.1]

### Changed

- The fork has its own extension id, `anwestm.sysml-v2-support` (display name *SysML v2.0 Language Support
  (anwestm)*), so it is installed beside the original `JamieD.sysml-v2-support` and never replaced by its
  Marketplace updates. While the original is enabled the fork does not start and shows a warning with a link
  to it, instead of failing to register the same commands. Settings (`sysml.*`) carry over; saved per-extension
  state, such as the diagram kind chosen for an element, starts afresh.

## [0.65.0]

### Added

- Document-style diagrams that follow the graphical notation of the SysML v2
  specification (clause 8.2.3): General, Interconnection, Action Flow and State
  Transition Views, for `view` usages in the model and as automatic views of
  packages, parts, actions and states. Diagrams are styled with CSS: built-in
  `document`, `omg-spec` and `dark` themes (`sysml.diagrams.theme`) and a
  workspace stylesheet on top (`sysml.diagrams.stylesheet`).
- Connection definitions drawn as lines between their end definitions (with
  direction indication) and n-ary ones as a dot with segments; *ends*,
  *performed by* and *exhibited by* compartments; «allocate» arrows; connection,
  interface, allocation and flow rows with what they connect (Tables 10-17).
- Notation conformance tests for the representative notation tables (Tables 4,
  9–11, 14, 15, 17, 24, 25) and layout tests.
- A **SysML** activity bar with **Model**, **Diagrams** and **Properties** views.
  Properties shows the element at the cursor, or the node clicked in a diagram,
  drawn like a diagram node, with links to its types, features and usages.
- **Open Live Diagram to the Side** (Ctrl+K V): a diagram of the element at the
  cursor that follows the cursor, with **Lock** to keep a view. It goes by the
  same rule as the Diagrams view (a part with ports or a top-level part with
  inherited parts has a diagram of its own), leaves no Back/Forward history while
  following the cursor, and keeps a view navigated to until the cursor enters
  another element with a diagram of its own.
- **Show Diagram As…** and a kind list in the diagram toolbar: show an
  element's automatic view as another kind (e.g. a part definition as a General
  View, a package as an Interconnection View), kept per element.
- Diagram tabs, one per view, with drill-down, Back/Forward, a breadcrumb and
  **Create View…**, which writes a `view` usage into the model.
- Call-behaviour navigation: a rake mark on nodes with a diagram of their own,
  double-click to open it, **Open Definition Diagram**, **Open Element Diagram**
  and **Show Usages…**.
- Nodes placed by hand, saved in a layout file beside the model
  (`*.sysml.layout.json`), with snapping (`sysml.diagrams.snapGrid`), routing
  around placed nodes, line jumps (`sysml.diagrams.lineJumps`), **Reset Diagram
  Layout** and **Reset Position**.
- Fine-tuning diagrams by hand, saved in the layout file: resize nodes, move
  ports along their node or to another side, move labels, shape edges by
  dragging their segments, select several nodes and **Arrange** them (align,
  distribute, same size), **Hide from View** and **Show Hidden**, nudging with
  the arrow keys, and undo/redo of layout changes (Ctrl+Z, Ctrl+Shift+Z).
- **Sequence View** (8.2.3.9, 8.2.3.16): lifelines with event dots, messages in order with
  `name of Payload`, successions between events and self-messages; an automatic view of an occurrence or
  part that owns messages, under it in the Diagrams tree, and `view … : SequenceView`.
- Use case notation in the General View (8.2.3.21, 8.2.3.25): actors as stick figures, subject and actor
  links to their use case, and `include use case` as an «include» arrow.
- Send and accept actions (8.2.3.17, Table 15 "Send Action", "Accept Action"): a flag at the top left and
  what they send or accept under the name, with `to`, `via` and `when` in bold; a state's `entry send …`
  and `do accept …` in its state actions compartment.
- The rest of Table 15 in the Action Flow View: «assign» nodes (`x := 1`), «loop» nodes with their
  `while condition`, `until condition` or `for iterator` and `loop body`, and «if» nodes with
  `if condition`, `then body` and `else body`. A loop's body is drawn as an action flow inside the loop
  (Table 15, p. 94), or as text with `sysml.diagrams.actionBodies: "textual"`; if bodies are text with
  keywords in bold. An action's
  attributes are listed above its titled action flow. A flow to or from a send or accept action ends at
  a pin for its payload; a parameter bound by its value (`in item scene = trigger.scene;`) is a binding
  `=` to what it names, also to a port of an exposed part.
- Flows on connections (8.2.3.16 `flow-on-connection`): a flow between the same two ports as a connection
  is drawn as an arrowhead on that connection, with its payload in the label.
- **Export All Diagrams as SVG…** and an **Open Diagram** button on Model view items.
- A getting-started walkthrough for the diagram workflow.
- «alias» lines under a definition's or usage's name (Table 4 `definition-name-with-alias`), naming each
  alias as the view names it.
- End multiplicities of a binary connection (`connect [1] a to [0..*] b`) at its ends.
- A `view` typed by GridView, BrowserView or GeometryView (also `grv`, `bv`, `gev`) says in its frame that the
  kind is not drawn yet and is shown as a General View (a BrowserView as a tree); the Diagrams view names it
  "GridView (as GeneralView)".
- Conformance fixtures and tests for Tables 5-8 (attributes, enumerations, occurrences, items), 18-20 (calcs,
  constraints, requirements), 24 (views and viewpoints) and 26 (metadata definitions).

### Fixed

- A view usage owned by a part or definition is listed in its *views* compartment (Table 24); views were left
  out of the feature list.
- A binding or connection to an attribute of the part itself (`bind payload.mass = massBudget;`) is drawn,
  to a proxy on that part's boundary; a connection with an end that cannot be drawn no longer leaves a
  lone proxy dot behind.
- A declared view that exposes nothing (`part def P { view v : iv; }`) shows what it is declared in, as that
  element's automatic view of the view's kind, instead of an empty frame; its frame lists no expose.
- Decision and merge diamonds: branches leave or arrive at separate vertices instead of running in
  parallel from one point, and the node's name is placed clear of them.
- Edges inside an action, part or state are spaced as at the top level, so an arrowhead no longer sits
  on a bend just before its node.

### Changed

- Markdown `sysmlv2-view` fences use the new renderer in the document theme; `view`
  accepts a view usage, an element or a standard view kind.
- Model Workbench, Architecture Explorer (now **Impact Analysis**) and Model Dashboard (now **Model Metrics**)
  share a stylesheet with the diagrams, and are in a **SysML Analysis** submenu and the Model and
  Diagrams views' menus. Their commands, tabs and headings have the same names.
- Impact Analysis and the Model Workbench work on the same model as the diagrams (every model file of
  the workspace) and refresh with them; **Load model files** is gone. Impact Analysis follows the
  cursor and the diagram selection (pin to keep one) instead of listing elements, and draws an answer
  as a diagram in the diagrams' notation and theme, all findings at once, marking a finding's trace when
  it is clicked. Findings open in source or in their diagram.
- **Analyze Impact…** on a diagram node, in the Model and Diagrams views, the editor's context menu and
  the Properties view.
- The diagram toolbar uses icon buttons, as the other panels do; Model Metrics uses only the shared
  stylesheet, also while loading; Workbench requirement text cells grow as you write.
- Command titles no longer repeat the SysML category; the status bar shows
  `SysML ✓` or the number of problems, without a coloured background.
- The language server is a fork of `sysml-v2-lsp` (anwestm/sysml-v2-lsp) that
  reports successions with guards, parallel states, connector end names, and send, accept, assign, if
  and loop actions.
- **Report Issue** and the repository links point to this fork.

### Removed

- The Model Visualizer and its views (Sequence, Case, Package, Graph, Tree and
  Hierarchy), `sysml.visualization.defaultView`, `sysml.export.defaultScale` and
  the visualize-folder and visualize-package commands.
- Feature Explorer, Feature Inspector and the SysRunner game.
- The `cytoscape` dependency (the Architecture Explorer's canvas).

## [0.64.0]

### Changed

- Update `sysml-v2-lsp` from 0.48.0 to the published npm package 0.50.0,
  including grammar v2026.09.3 and the upstream KerML/model compatibility fixes.

### Security

- Refresh locked `cross-spawn`, `glob` and `minimatch` versions within existing
  compatible ranges to resolve dependency audit findings.

### Fixed

- Register `.kerml` documents as KerML and enable shared language/model tooling in
  both language modes, preserving explicit language-mode overrides.
- Preserve language, declared-name and resolved relationship identity metadata
  through model conversion; include event, occurrence, case and rendering
  elements in shared feature inspection.

## [0.63.0]

### Changed

- Update `sysml-v2-lsp` from 0.45.0 to the published npm package 0.48.0.

### Fixed

- Include the upstream fix for duplicate sequence-diagram messages and messages
  leaking from nested occurrences (daltskin/sysml-v2-lsp#191).
- Refresh visual-parity checks to load the pinned modular renderer and its assets,
  including declared-name metadata and existing activity-layout fixes.

## [0.62.0]

### Fixed

- Resolve view expose targets using declared names and short names, including
  qualified names and namespace wildcards, without matching display labels (#139).
- Preserve one pruned hierarchy when filtering view elements by metaclass or
  metadata, instead of duplicating nested subtrees (#140).

### Changed

- Update `sysml-v2-lsp` from 0.44.0 to the published npm package 0.45.0.

## [0.61.0]

### Changed

- Update `sysml-v2-lsp` from 0.43.0 to the published npm package 0.44.0.

### Fixed

- Keep calculation body parameters scoped to their owning calculation usage, avoiding
  false `ambiguous-namespace-name` diagnostics across separate calculation bodies.
  Duplicate parameters within one body still report errors.

### Security

- Include upstream Hono dependency fixes for CVE-2026-126210, CVE-2026-126343,
  CVE-2026-126355, CVE-2026-126356, CVE-2026-126357, CVE-2026-126358, and
  CVE-2026-126359 through the bundled language server.

## [0.60.0]

### Changed

- Update `sysml-v2-lsp` from 0.40.0 to the published npm package 0.43.0.
- Update development tooling, D3 and ELK, including c8 12 and glob 14.
- Keep TypeScript 6.0.3 until TypeScript ESLint supports TypeScript 7, and retain
  VS Code types 1.125.0 to match the minimum supported extension host.

### Security

- Require glob 14.0.4 and minimatch 11.0.5 across the dependency tree to address
  CVE-2026-118773 and CVE-2026-118764, including the language client's matcher.

### Fixed

- Keep named decisions centered in Action Flow View by merging duplicate decision
  IDs once, and increase default row and branch spacing (#134).
- Wait for language-server quick fixes in desktop integration tests instead of
  assuming they are ready immediately after opening a document.
- Read standard-library declarations without opening extra language-server
  documents in Unicode navigation tests, preventing delayed ambiguity diagnostics
  during coverage runs.

## [0.59.0]

### Changed

- Update `sysml-v2-lsp` to 0.40.0 and `vscode-languageclient` to 11.0.0.
- Consolidate Dependabot development dependency updates for Node.js types,
  TypeScript ESLint, Cytoscape, ESLint, and Playwright.

### Security

- Update `qs` to 6.17.1 and `serialize-javascript` to 7.1.4 to address
  GHSA-6pq8-jhm2-2vcw and GHSA-m5mm-p8h7-m29v.
- Require MSAL Node 7.x (at least 7.1.0) under the packaging toolchain's Azure Identity
  dependency to address GHSA-xcx6-jx8p-x3h5. Azure Identity still requests the
  vulnerable 6.x range, so a scoped override is required.

## [0.58.0]

### Changed

- Update `sysml-v2-lsp` from 0.37.0 to 0.39.0. The upstream experimental
  text-validation request remains disabled by default.

### Fixed

- Report short names that conflict with another declaration's name or short name.
  Keep ambiguous references unresolved in navigation, hover, references, rename,
  linked editing and hierarchy preparation, including qualified and feature paths.
- Preserve all conflicting declarations when an element's name and short name
  conflict with different declarations.

## [0.57.0]

### Fixed

- Use `sysml-v2-lsp` 0.37.0 for end-to-end Unicode quoted identifiers,
  including navigation, hover, references, safe cross-file rename and quoted
  completions. Keep editor ranges aligned after emoji and other astral characters,
  and select complete quoted names, including escaped quotes and backslashes (#120).
- Fix false undefined-type warnings for quoted unit values such as
  `attribute :>> referenceUnit = 'Ω';` and recognize Unicode standard-library
  short names through the updated language server (#120).

## [0.56.0]

### Added

- Add a local Architecture Explorer for removal impact, affected requirements,
  documented connector rationale, and shortest modeled implementation traces.
- Support source navigation, animated complete traces, paginated findings,
  multi-file models, stale-answer invalidation, and Visualizer/context-menu entry points.
- Add an architecture sample, real-LSP preview, and desktop/mobile browser tests.
- Add an Architecture Explorer screenshot to the README modeling tools gallery.
- Add shared cancellable progress, **Cancel Active Operations**, an operation timeout,
  and an optional aggregate UTF-8 source budget without file-count caps.

### Changed

- Update `sysml-v2-lsp` to 0.36.0 for connector resolution, quoted-name and
  inheritance fixes, and decoded workspace-folder logging.
- Run native-host startup tests before document-opening suites and keep writable-API
  mock tests in the unit host to avoid read-only VS Code API failures in CI.
- Standardize model actions as Visualize Model, Inspect Model Metrics, Edit Model,
  and Analyze Model Relationships without changing command IDs.
- Default preloading to `always` and initialize folder/workspace models without an
  open editor; preserve explicit preload overrides and retain trees on editor close.
- Match server scan exclusions through `sysml.scan.skipDirectories`; deprecate the
  unused `sysml.workspace.excludePatterns` setting.
- Coalesce workspace loads and duplicate file notifications, reuse completed trees,
  retry unavailable models, distinguish parsed-empty responses, and invalidate caches
  on disk edits, parse completion, and explicit refresh.
- Cache parsed empty models and deduplicate identical requests; bound folder-diagram
  concurrency to four and avoid opening unrelated documents for Dashboard discovery.
- Preserve Dashboard failure/cancellation states after successful loads, request
  complexity only after parsing, and clear Architecture selections when models change.
- Decode status-bar filenames, reduce routine parse and editor-focus logging, and delay shared progress
  notifications by 500 ms; keep internal preview, edit, export, and nesting safeguards.
- Remove disabled resource-limit checks and duplicate model validation; retain the
  optional source byte budget, cancellation, timeouts, and active safety guards.

## [0.55.0]

### Added

- Render referenced SysML/KerML models in built-in Markdown preview with `sysmlv2-view`
  YAML fences, named view scoping, standard SysML view names and Visualizer renderer views
  such as `graph`, and read-only pan/zoom.
- Share the Visualizer's snapshot conversion, shell, and renderers with Markdown preview;
  lazy-load local assets, deduplicate model loads, and batch refreshes after model changes.
- Export Markdown fences to adjacent SVG images and a portable Markdown copy using
  **SysML: Export Markdown Diagrams to SVG**.
- Bound preview model size/depth/element counts, reject workspace escapes and symbolic
  links, isolate fence errors, and link oversized models to the Model Visualizer.
- Add a multi-view sample document and a real-LSP browser preview harness.
- Add a 56-case visual parity gate against the pre-refactor Visualizer, comparing
  model payloads, SVG, CSS, and screenshots across light/dark desktop/mobile views.

### Changed

- Update `vscode-languageclient` to 10.1.2, Node typings to 26.6.4, and Mocha to 12.0.3.

### Fixed

- Keep VS Code typings aligned with the supported minimum by excluding them from Dependabot updates.
- Block release preparation and publishing when the required changelog section has no release notes.
- Discover diagrams inserted during native Markdown preview hydration and dispose
  the content observer when the preview closes.
- Coalesce identical in-flight Model Explorer workspace loads to avoid duplicate
  model requests and repeated completion log entries during editor changes.
- Honor explicit diagram selection over view rendering directives and preserve empty
  expose/filter results rather than falling back to the entire model.
- Render view names as text instead of HTML, and offload Visualizer ELK layouts to the
  existing worker while Markdown layouts run on the main thread.
- Preserve the scoped-view dropdown arrow and toolbar spacing when rendering names safely.
- Reject symbolic links in export destinations and preserve list/blockquote containers
  when replacing fences with image references.
- Apply named scopes to sequence/activity DTOs and resolve custom view inheritance
  in its defining namespace, rejecting cycles and ambiguous definitions.
- Preserve unchanged diagrams across Markdown prose edits, coalesce model reloads,
  and cancel superseded work with at most one active load per model.
- Correlate SVG responses to export requests and wait for force layouts and fitting
  transitions to settle; queue updates received while rendering.
- Defer the LSP and full SysML host for ordinary Markdown while keeping desktop MCP
  discovery available independently; release completed, superseded, and disposed
  force simulations.

## [0.54.0]

## [0.53.0]

### Changed

- Includes `sysml-v2-lsp` to 0.33.0 changes, which identifies every declared element by a `symbolId`, reports
  flow and succession-flow usages, and leaves anonymous elements (`part : Engine;`,
  `connect a.p to b.p;`) without a name.
- Update `sysml-v2-lsp` to 0.34.0, which reports only an element's own multiplicity (a definition
  or connection no longer takes the multiplicity of a nested element or end, and a unit such as
  `default 0 [kg]` is not a multiplicity) and keeps names that match unreserved keywords (`step`,
  `function`, ...).

### Fixed

- Show anonymous elements by their `displayName` in the Model Explorer and diagrams (e.g.
  `: Engine[2]`, `vacant→occupied`) instead of blank labels, without repeating the type already
  in that name, and keep anonymous siblings distinct by `symbolId` when merging packages and
  laying out diagram nodes. Relationships declared by an anonymous element keep a visible source.
- Show anonymous complexity hotspots on the Model Dashboard instead of an empty name.
- Use absolute URLs for README screenshot click-through links so they no longer break on the
  VS Code Marketplace, which only rewrites relative image sources.

## [0.52.0]

### Fixed

- Update `sysml-v2-lsp` to 0.32.0 for corrected namespace diagnostics and anonymous-element
  identity, and require patched `brace-expansion` dependencies to clear current advisories.
- Initialize the telemetry Workbook extension-version filter independently so its dynamic options
  cannot be blocked by other required parameters, and exclude reserved `999.*` synthetic pilot
  versions from all Workbook analytics. Use Workbook time parameters directly so localized date
  expansions remain valid KQL.
- Add version-adoption, environment, VS Code-version and release-regression panels, with visible
  heading explanations and rounded derived values for easier scanning.
- Limit high-frequency background model-operation telemetry to one sample per minute per extension
  host so it cannot dominate ingestion or crowd out user-facing events; reviewed errors remain
  separately reported. Add bounded parser/model-build timings to that existing sample without
  collecting file identity, size or content, using a versioned workspace transformation rule for
  reliable activation.

## [0.51.0]

### Changed

- Updated extension packaging to `@vscode/vsce` 4 while preserving VS Code 1.125 API compatibility.

### Fixed

- Initialize Azure telemetry Workbook host and extension-version filters before analytics queries run.

## [0.50.0]

### Added

- **Model Workbench** for editing requirements, elements and relationships, with scoped views,
  edit previews, undo and bulk CSV/TSV paste.
- Editable traceability matrices with coverage checks and CSV export.
- Consent-controlled, content-free usage telemetry with maintainer analytics,
  privacy disclosures and reviewable issue reports.

### Changed

- Updated `sysml-v2-lsp` to 0.31.0 with the published `sysml-v2-grammar` v2026.08.1 release, corrected expression precedence, explicit visibility on sample imports, and clearer ambiguous-name diagnostics.
- Refreshed documentation, screenshots and the smart-home sample.
- Excluded development caches and repository metadata from release packages.

### Fixed

- Workbench refresh after source edits, clearing stale synchronization errors and edit state.
- WSL and remote Extension Host debugging reliability.
- Support Mocha 12 in browser-host tests by isolating its UMD bundle as CommonJS
  and explicitly selecting the DOM-free console reporter.

## [0.49.0]

### Added

- `sysml.validation.disabledCodes` suppresses selected diagnostic codes (for example, `missing-doc`) and refreshes open documents immediately (#97).
- Documented all 16 suppressible diagnostic codes and added selectable values in VS Code Settings.

### Fixed

- Workspace preloading now honors `always`, `workspaceOnly`, and `never`, including nested unopened SysML and KerML files in ordinary folders (#96).
- Opposite FSM transitions now follow separate paths with separate labels instead of appearing as one bidirectional transition; parallel self-loops also use distinct paths (#98).

### Changed

- Replaced the local LSP tarball dependency with the published `sysml-v2-lsp` 0.29.0 package, pinned exactly for reproducible installs.

## [0.48.0]

## [0.47.0]

### Fixed

- Updated `sysml-v2-lsp` from 0.26.0 to the published 0.27.0 package to fix false `circular-containment` diagnostics for referential usages and recursive composite type structures ([sysml-v2-lsp#101](https://github.com/daltskin/sysml-v2-lsp/issues/101)).
- Updated js-yaml to 4.3.2 and Morgan to 1.12.1, addressing the reported Dependabot alert and newly discovered npm advisories. The published language server also incorporates its dependency security fixes.

## [0.46.0]

### Fixed

- **No false `unused-definition` warning for a part used as a connection source** ([#80](https://github.com/daltskin/VSCode_SysML_Extension/issues/80)) — updated the bundled `sysml-v2-lsp` dependency so anonymous shorthand connections such as `connect a.outP to b.inP;` no longer overwrite the source part usage's symbol and discard its type reference.
- **Standalone MCP clients receive structured, host-neutral tool results** ([#81](https://github.com/daltskin/VSCode_SysML_Extension/issues/81)) — the bundled server now emits `structuredContent` with a JSON text fallback, avoiding heuristic payload extraction. Copilot-only `ACTION REQUIRED` and initialization prose is omitted outside the VS Code launch path.
- **Documentation prose no longer creates false visibility labels** ([#82](https://github.com/daltskin/VSCode_SysML_Extension/issues/82)) — Model Explorer visibility now comes from the parsed SysML membership prefix, so phrases such as `PCM-protected` do not label an otherwise public element as `protected`.
- **Documentation stays on its owning element and renders without comment gutters** ([#83](https://github.com/daltskin/VSCode_SysML_Extension/issues/83)) — a first member's documentation no longer appears on its package in Model Explorer or MCP symbol output, and conventional multiline `*` prefixes are removed from hovers and inspector text according to the KerML processing rules.
- **State Transition View receives authoritative transition edges** ([#84](https://github.com/daltskin/VSCode_SysML_Extension/issues/84)) — the bundled language server now records `first`/`then` endpoints and accepter labels, avoids anonymous-transition name collisions, emits transition relationships for the visualizer, and renders the same edges in MCP state previews.
- **Action Flow View now preserves declared succession branches** ([#85](https://github.com/daltskin/VSCode_SysML_Extension/issues/85)) — explicit `first`/`then` edges, including `start`/`done` links, now drive both the visualizer and MCP preview. When no succession data is available, actions render without edges rather than being misleadingly connected in declaration order.
- **Feature Explorer now groups resolved features by their actual kinds** ([#86](https://github.com/daltskin/VSCode_SysML_Extension/issues/86)) — canonical metaclass names and legacy lowercase server kinds both map to the correct Parts, Ports, Attributes, Actions, States, and other groups, with matching feature icons. Resolved feature details now include available type, multiplicity, direction, visibility, derived, and readonly metadata.
- **Development dependency security updates** — refreshed the lockfile to use `fast-uri` 3.1.7 and `qs` 6.16.0, resolving all known npm audit findings. The complete dependency tree now reports zero vulnerabilities.

### Changed

- **Updated `sysml-v2-lsp` from 0.24.0 to the published 0.26.0 package**, incorporating the fixes for issues #80–#86 and current language-server changes.
- **Preserved VS Code diagram rendering behavior** by explicitly enabling the server's Copilot mode for both the extension-provided MCP definition and the repository's local development MCP configuration.

## [0.45.0]

### Changed

- **Reduced production dependency surface** — moved `elkjs` to `devDependencies` (it is only a build-time source for the vendored `media/vendor/elk.bundled.js` bundle, consistent with `d3`/`cytoscape*`). Runtime production dependencies are now just `sysml-v2-lsp` and `vscode-languageclient`. Advisories in the vendored visualization libraries no longer require an extension release.

### Removed

- **Removed unused `ts-node`** devDependency (unit tests run compiled `.js` output).

### Fixed

- **Cleared all high-severity npm advisories** (`brace-expansion`, `fast-uri`, `js-yaml`) — these originated solely from dev-only tooling (`@vscode/vsce`, `mocha`) and never shipped to users; `npm audit` is now clean.

## [0.43.0]

### Fixed

- **`join` control node now renders as a synchronization bar, not a diamond** ([#62](https://github.com/daltskin/VSCode_SysML_Extension/issues/62)) — in the Action Flow view, `join` nodes were incorrectly drawn as decision/merge diamonds. The root cause was upstream: the language server did not emit control nodes as typed elements, so the extension fell back to name-based guessing that grouped `join` with `merge`. The Action Flow builder now uses the authoritative `fork`/`join`/`merge`/`decide` types provided by the language server, and the name-based synthesis fallback (used only for undeclared flow endpoints) no longer collapses `join` into `merge`.

### Changed

- **Bumped `sysml-v2-lsp`** to pick up first-class SysML v2 control-node kinds (`ForkNode`/`JoinNode`/`MergeNode`/`DecisionNode`) and the latest OMG SysML v2 ANTLR grammar.
- **Updated npm dependencies and resolved all high-severity advisories** — `npm audit` is now clean (fixed `brace-expansion`, `fast-uri`, `js-yaml`, `linkify-it`), and `eslint`/`typescript-eslint`/`cytoscape`/`mocha`/`rimraf`/`glob` and others updated within range.

### Added

- **Action Flow view contract tests** — `src/test/actionFlowContract.test.ts` locks in correct control-node shape mapping (fork/join → bar, merge/decide → diamond) and the synthesis-fallback classification to guard against regressions of issue #62.

## [0.42.0]

### Fixed

- **State Transition View now renders transition edges** ([#60](https://github.com/daltskin/VSCode_SysML_Extension/issues/60)) — transition source/target (and the `accept` trigger as edge label) are recovered from the SysML source, covering inline and named/multi-line forms plus `then`-succession chains (`state idle; then state active;`). Undeclared transition targets are synthesized as nodes, and the `entry; then …` transition renders as an initial pseudostate (`[*] → firstState`).
- **State Transition View layout** — defaults to top-down flow, the initial pseudostate arrow connects flush to the start circle, and isolated states sit at the bottom.

### Changed

- **Raised minimum VS Code version to 1.125.0** — `engines.vscode` and `@types/vscode` bumped in lock-step.
- **Updated npm dependencies and resolved 2 high-severity advisories** (`form-data` → 4.0.6, `undici` → 7.28.0, via `@vscode/vsce`); `npm audit` now clean. Clears Dependabot PRs #52, #54, #55, #58, #59.
- **Bumped `actions/checkout` v6 → v7** in CI/release workflows (Dependabot PR #56).

## [0.41.0]

### Changed

- **Upgraded `vscode-languageclient` 9 → 10** — adopted the new LSP client API. `LanguageClientOptions.outputChannel`/`traceOutputChannel` now require a `LogOutputChannel`, so the shared `SysML` channel is created with `{ log: true }` and typed accordingly across `extension.ts` and the LSP client factories.
- **Bumped `sysml-v2-lsp` 0.21.0 → 0.22.0**, picking up two browser fixes:
  - The browser server no longer attempts to spawn a `worker_threads` parse worker (unavailable in a Web Worker); parsing runs inline, removing a misleading worker-failure log.
  - Go-to-Definition into bundled `sysml-stdlib:` documents now resolves regardless of URI authority/percent-encoding variations.

### Fixed

- Restored explicit `tsconfig` `types` (`node`, `vscode`, `mocha`) so Node/VS Code/Mocha globals resolve under TypeScript 6, fixing the post-upgrade compile errors and unit test failures.
- **`make web` runs headless** — the target now passes `--browser` (with a `WEB_BROWSER` override, default `none`) so the web extension can be served in CI/headless environments without launching a browser.

## [0.40.0]

### Added

- **Web extension support (vscode.dev / github.dev)** — the extension now runs as a true browser web extension in addition to desktop, with no server-side container required:
  - `browser` entry point (`dist/web/extension.js`) added alongside the desktop `main` entry, so the same `.vsix` activates in both hosts.
  - Platform-split LSP client factory — `createClient.ts` (desktop, Node child process over IPC) and `createClient.browser.ts` (web, language server in a **Web Worker** via `vscode-languageclient/browser`). `client.ts` now programs against the platform-neutral `BaseLanguageClient`.
  - SysML standard library is bundled into the browser server worker (no Node.js or filesystem), served on demand via a `sysml-stdlib:` content provider.
  - Node-only features (e.g. the MCP server) are guarded to the desktop host.
- **`esbuild.web.mjs` web bundler** — builds the browser extension bundle, swaps in the browser client factory, and copies the `sysml-v2-lsp` browser server worker to `dist/web/sysmlServer.js`. A `--tests` flag bundles the browser test suite.
- **Browser integration tests** — real-browser tests under `src/web/test/` run in the actual web extension host via [`@vscode/test-web`](https://github.com/microsoft/vscode-test-web), verifying activation and the Web Worker language server (document symbols, hover).
- **New npm scripts** — `build:web`, `watch:web`, `run:web`, and `test:web` for building, serving, and testing the web build.
- **New Makefile targets** — `make web` builds and serves the web extension locally like vscode.dev (with `WEB_PORT` override), and `make test-web` runs the headless browser integration tests.

### Changed

- `vscode:prepublish` now builds both the desktop (`tsc`) and web (`esbuild`) bundles so published packages work in both hosts.
- Documented browser/vscode.dev support and the dual-build architecture in `README.md` and `ARCHITECTURE.md`.

## [0.39.0]

### Fixed

- **Sequence View — arrows not rendering for `part def` containers** ([#44](https://github.com/daltskin/VSCode_SysML_Extension/issues/44)) — sequence diagrams declared inside a `part def` (with `event occurrence` participants and `message` statements) now render their messages as arrows. Two-part fix:
  - Downstream LSP (`sysml-v2-lsp` 0.19.0) — new extraction pass walks `part def` / `item def` / other container symbols for `flow`/`message` statements and emits them as sequence diagrams, complementing the existing `action def` / `action usage` passes.
  - Extension — `LspModelProvider` cache is now scope-aware. Previously a cached result from an earlier narrow-scope call (e.g. `['elements']` from the Model Explorer) would satisfy a later call requesting `sequenceDiagrams`, returning an empty/missing field and triggering the in-extension fallback synthesis (which produced participants but no messages). The cache now only returns an entry when every requested scope is present in the cached result.

## [0.38.0]

### Added

- **Grid / Connection layout toggle for General and Interconnection Views** — new `▦ Grid` / `⇄ Connection` toolbar button switches the General View and Interconnection (IBD) View between the existing declaration-order grid layout and a connection-driven ELK layered layout. In Connection mode, related parts cluster together and edges/connectors route around boxes instead of crossing them. Falls back silently to the grid layout if ELK cannot lay out the graph.

### Fixed

- **General View — port label overlap between adjacent containers** — when parts expose ports, port name labels are drawn outside the container on the left and right edges. With the previous fixed 30px column spacing, long port names would overlap the neighbouring container. The General View layout now measures each port name's rendered width (per side, matching the alternating left/right placement), and widens column spacing and left-edge padding just enough that no label can collide with an adjacent container.

- **Upgraded `sysml-v2-lsp` from 0.18.0 to 0.19.0** — inline with the latest 2026 04 OMG release

## [0.37.0]

### Added

- **Prepare Release workflow** — `prepare-release.yml` automates version bumping, CHANGELOG stamping, and tag creation via GitHub Actions `workflow_dispatch`
- **Composite setup action** — `.github/actions/setup/action.yml` centralises Node.js setup, LSP dependency switching, and `npm install` across all workflows

### Changed

- **Upgraded `sysml-v2-lsp` from 0.17.0 to 0.18.0** — brings enhanced symbol handling with specialization names and updated dependencies
- Refactored `ci.yml` and `release.yml` to use the composite setup action, eliminating repeated boilerplate
- Updated `RELEASE_CHECKLIST.md` to reference the new prepare-release workflow
- Removed manual `version:*` and `release:*` npm scripts (superseded by prepare-release workflow)

### Fixed

- **"Go to References" missing anonymous interface usages** ([#34](https://github.com/daltskin/VSCode_SysML_Extension/issues/34)) — downstream LSP now indexes anonymous typed interface usages (e.g. `port pwrOut : ~PwrHeaterIface`) in the symbol table
- **False parse errors from stale DFA states** — downstream LSP retry logic now correctly detects and clears stale DFA states instead of checking pre-seed status

## [0.35.0]

### Fixed

- **DFA snapshot coverage** — expanded warmup text with prefix metadata (`#Safety`, `#Security`), nested `action def` inside `part def`, `then state` succession shorthand, and nested subviews; regenerated DFA snapshot eliminating false parse errors for these constructs
- **False `invalid-constraint-body` warning in viewpoints** — `require constraint { doc /* ... */ }` inside `viewpoint` bodies no longer flagged as invalid
- **`view-showcase.sysml` syntax** — corrected `entry state idle` to `state idle` in `OperatingStates` state def

## [0.34.0]

### Added

- **SysML v2 View/Viewpoint support** — views with `expose`, `filter`, and `render` directives now drive the visualizer dropdown and diagram selection
- **Boolean filter expressions** — `filter` directives support `or`, `and`, `not`, and parenthesised grouping (e.g. `filter @PartUsage or @PortUsage`)
- **Textual notation renderer** — `render asTextualNotation` displays scoped elements as monospace SysML text with coloured keywords and click-to-navigate
- **Subview hierarchy** — nested view usages shown with `↳` indent in the dropdown; `parentView` tracked through the element tree
- **View definition inheritance** — view usages inherit `filter`, `render`, and `expose` from their view definition type
- **Package-level filter extraction** — `filter` directives inside `package` bodies are collected alongside view-body filters
- **Transitive port type hierarchy** — port compatibility checks walk specialisation chains and detect common ancestors before flagging warnings
- **Viewpoint satisfaction diagnostic** — `view-no-scope` info hint when a view usage has no `expose` or `filter`
- **`view-showcase.sysml` sample** — 17 view usages demonstrating all supported view/filter/render scenarios
- **View filter contract tests** — 45 new extension tests covering boolean expressions, metaclass resolution, metadata matching, subview tracking, and render mappings
- **LSP test coverage** — 13 new tests for transitive type hierarchy, viewpoint diagnostics, and symbol table view/filter/expose/rendering extraction

### Fixed

- **Multi-filter AND semantics** — multiple `filter` directives now correctly combine with AND; previously the fast path used set union (OR)

### Removed

- Dead code: unused `_lastUpdateTime` field and unreferenced `findElementInParent()` method

## [0.33.0]

### Added

- **LSP model caching** — `LspModelProvider` now caches results by URI, avoiding redundant LSP requests when multiple consumers (model explorer, visualization, feature inspector, dashboard) query the same file
- **Consolidated file-change notifications** — save, edit, and file-system-watcher events are debounced into a single 300ms notification per URI, eliminating up to 3 redundant panel refreshes per save
- **Parallel workspace loading** — model explorer loads files in chunks of 4 concurrently instead of sequentially, improving workspace load times
- **Dependabot configuration** — automated dependency updates for npm and GitHub Actions with grouped minor/patch PRs
- **`npm audit` in CI** — lint job now runs `npm audit --audit-level=high` to catch known vulnerabilities
- **LSP dependency management scripts** — `lsp:local`, `lsp:npm`, and `lsp:which` scripts for switching between local and npm LSP versions

### Changed

- Updated `sysml-v2-lsp` dependency from 0.12.0 to 0.13.0 — batch parsing bug fixes (DFA pre-seed retry, error listener ordering, SLL error collection)
- Upgraded `typescript` from 5.x to 6.0.2
- Upgraded `eslint` from 9.x to 10.2.0 and `@eslint/js` to 10.0.1
- Upgraded `@types/node` from 24.x to 25.6.0 and `@types/vscode` to 1.116.0
- Upgraded `cytoscape` to 3.33.2 and `@vscode/vsce` to 3.9.0
- Unit tests now run compiled `.js` output instead of using `ts-node`, fixing compatibility with Node 22+ ESM resolution
- Release workflow restricted to `main` branch and version tags only

### Fixed

- **Unit test failures on Node 22** — replaced CJS `Module._resolveFilename` vscode mock hook with a plain `.cjs` require hook that works with Node 22's ESM module resolution
- **Release workflow running on non-main branches** — added branch guard (`main` and `v*` tags only)
- **CI YAML syntax errors** — converted inline `node -e` scripts to YAML block scalars to avoid nested quote issues

### Removed

- Deprecated `downlevelIteration` option from `tsconfig.json` (unnecessary with ES2022 target, deprecated in TypeScript 6)

## [0.32.0]

### Changed

- Updated `sysml-v2-lsp` dependency from 0.11.0 to 0.12.0

## [0.31.0]

### Added

- **DFA snapshot pre-seeding** — ANTLR parser DFA tables are pre-built at compile time and loaded at startup, eliminating cold-start ATN simulation. Benchmarks show **35–500x faster** per-file parsing and **~120x aggregate throughput** improvement across files of all sizes
- **DFA self-healing** — if the pre-seeded DFA has incomplete coverage for a construct, the parser automatically clears and retries with a full LL pass, then subsequent parses benefit from the corrected states

### Changed

- Updated `sysml-v2-lsp` dependency from 0.10.0 to 0.11.0 — DFA pre-seeding, worker DFA retry logic, cross-file requirement diagnostics, narrowed expression-operator suppression, keyword set derived from ANTLR lexer at runtime

### Fixed

- **False parse errors from worker thread** — worker now mirrors the main-thread DFA retry logic; raw worker diagnostics are re-derived through the diagnostics provider to apply grammar-limitation suppression
- **Flaky cancellation test** — widened timing margins in `loadWorkspaceModel` cancellation test to eliminate race condition
- Security: patched `brace-expansion` CVE (GHSA-f886-m6hf-6m8v) via npm override

## [0.30.0]

### Added

- **Parse orchestrator test suite** — debounce, cancellation, rapid-edit, and cold/hot-start scenarios (#23)

### Changed

- Updated `sysml-v2-lsp` dependency from 0.9.0 to 0.10.0 — off-main-thread worker parsing, enum value recognition, early-open document queue
- Release workflow accepts version number parameter; added warnings for failed marketplace/Open VSX publishes

## [0.29.0]

### Added

- **Worker thread parsing** — ANTLR parsing now runs in a dedicated `worker_threads` thread; diagnostics appear immediately while the symbol table builds on the main thread, keeping hover/completion/go-to-def responsive
- **Parse lifecycle test suites** — tests covering `ModelExplorerProvider` concurrency (queuing, cancellation, rapid edits, workspace/file mode transitions) and `ParseOrchestrator` debounce/cooldown/guard logic
- **Enum value symbol extraction** — bare enum values (`red;`) and explicit enum values (`enum red;`) inside `enum def` bodies now produce `EnumUsage` symbols in the symbol table

### Fixed

- **Redundant re-parsing on activation** — `parseDebounceTimer` now clears correctly after firing; 3-second cooldown on `notifyServerParseDone` prevents cascading re-parses during cold start
- **False-positive "no viable alternative at input 'import'"** — DFA snapshot regenerated to cover bare `import` (without `private`/`public` prefix); server defers diagnostics for documents opened before DFA is loaded
- **False "empty enum" hint** — `checkEmptyEnum` validator no longer flags enums with bare values as empty
- **Status bar bug fix**

## [0.28.0]

### Added

- **Requirement satisfy/verify diagnostics** — warnings for unsatisfied and unverified requirements
- **Cross-file go-to-definition** — Ctrl+Click navigates to definitions in other workspace files and standard library packages
- **Library unit resolution** — SI and USCustomary units (`kg`, `foot`, `knot`, etc.) resolve in constraint expressions

### Changed

- Updated `sysml-v2-lsp` dependency from 0.8.0 to 0.9.0
- CI/release workflows updated to Node.js 22 LTS; GitHub Release action bumped to v4
- Sequence diagram spacing adapts to label width; long labels truncated with tooltip

### Fixed

- **False-positive syntax errors suppressed** — arithmetic operators, collection expressions (`->select`, `->collect`), and unit expressions (`W/m^2`) no longer flagged inside block bodies
- **Concatenated type names**
- **Keyword validator** — `collect`, `xor`, `null`, `implies` no longer flagged as misspelled keywords

## [0.27.0]

### Added

- **Metadata visualization** — `metadata def` and `metadata` elements now render as first-class structural nodes in diagram views
- **Base type display on nodes** — diagram nodes show specialization and typing relationships using SysML notation (`:>` for definitions, `:` for usages)
- **Attribute values in diagram nodes** — definition nodes display attribute values inline

### Changed

- Updated `sysml-v2-lsp` dependency from 0.7.0 to 0.8.0
  - Fixed `extractName()` picking up prefix metadata annotation names instead of element names
  - Metadata annotations extracted and emitted in model DTOs

### Fixed

- **Metadata keyword text colour** — `metadata def` and `metadata` keywords now render in purple (`#D4A5FF`) instead of falling through to the grey default

## [0.26.0]

### Added

- Model Explorer package context menu action: **View Model Dashboard**
- Model Dashboard now support workspaces

### Changed

- LSP updated to 0.7.0
  - Improved semantic validation
  - New quick fix actions
  - Model Complexity Index calculation tweaks
  - Model Dashboard workspace targeting UI: file/semantic mode toggle with filtered target dropdown
  - Updated to OMG 2026-02 - SysML v2 Release

### Fixed

- Visualizer filter reliability across diagram data sources (including non-standard element collections)
- State transition rendering for qualified names and selected-machine transition mapping
- Webview disposal race conditions in visualizer updates/postMessage paths
- Model Dashboard auto-refresh on file changes while open

## [0.25.0]

### Added

- **Comprehensive test suite** — new test files covering CodeLens, diagram buttons, editing features, MCP server, Model Explorer integration, performance and visualization panel (224 tests total, 176 unit + 48 integration)
- **CI pipeline restructured** — split into 3 parallel jobs: `lint`, `unit-tests`, and `integration-tests` (runs after lint + unit pass)
- **Release pipeline test gate** — `test` job must pass before the `release` job runs

### Changed

- Updated `sysml-v2-lsp` dependency from 0.5.1 to 0.6.0
- Makefile: `make test` runs unit tests only; `make test-integration` runs the full Extension Host suite

### Fixed

- **`end port` validation false positive** ([#15](https://github.com/daltskin/VSCode_SysML_Extension/issues/15)) — parser erroneously rejected `end port`, `end part`, `end item`, and other `end <keyword>` syntax in interface/connection definitions; root cause was a stale DFA snapshot in the LSP server that didn't cover the new grammar paths
- **DFA snapshot robustness** — LSP parser now retries with a cleared DFA when pre-seeded states produce parse errors, preventing stale snapshots from causing silent failures

## [0.24.0]

### Changed

- Updated `sysml-v2-lsp` dependency from 0.5.0 to 0.5.1 (enhanced code actions with structured diagnostic data, qualified name resolution)
- Simplified CI configuration by removing Node.js version matrix

## [0.23.0]

### Changed

- Updated `sysml-v2-lsp` dependency from 0.4.1 to 0.5.0

### Fixed

- Removed `minimatch` override from `package.json`

## [0.22.0]

### Added

- **Feature Inspector panel** (`src/panels/featureInspectorPanel.ts`) — cursor-tracking webview showing resolved type information, specialization breadcrumbs, feature tables with direction/multiplicity/modifier badges, clickable type drill-down, and navigation history with back button
- **Feature Explorer tree view** (`src/explorer/featureExplorerProvider.ts`) — master-detail sidebar showing resolved type info, specialization chains, and feature groups (parts, ports, attributes, etc.) for the selected definition
- **Model Complexity Index (MCI)** — status bar indicator (0–100 score) with hotspot detection for complex elements, documentation coverage, coupling analysis, and textual rating
- **Model Explorer workspace modes** — toggle between **By File** and **Semantic Model** views; workspace-wide model loaded automatically for `.code-workspace` projects; active document auto-revealed in tree
- **Diagnostic-reactive status bar** — live error/warning counts with colour-coded icons (`$(error)` / `$(warning)` / `$(check)`); click to open the Problems panel
- **LSP server health in status bar tooltip** — uptime, heap/RSS memory usage, and cache statistics (documents, symbol tables, semantic tokens)
- **`SysML: Show Type Hierarchy`** command — surfaces VS Code's built-in type hierarchy view for SysML definitions
- **`SysML: Show Call Hierarchy`** command — surfaces VS Code's built-in call hierarchy view for action/state invocations
- **`SysML: Toggle View: By File / Semantic Model`** command — switch Model Explorer between file-based and semantic views
- **Workspace pre-parsing settings** — `sysml.workspace.preloadOnOpen` (`always` / `workspaceOnly` / `never`) and `sysml.workspace.excludePatterns` (glob array)
- **Camera Example** multi-file sample (`samples/Camera Example/`) — `.code-workspace` with 8 SysML files covering General View, Interconnection View, Activity, Sequence, State, and Use Case diagrams
- **Animated parse progress indicator** — status bar animation showing parse stages (assembling model, building blocks, linking elements) with real-time progress feedback

### Changed

- **`SysML: Clear Parse Cache`** enhanced — now flushes server caches (documents, symbol tables, semantic token sets) with reported counts, then re-parses the active file immediately
- **Model Dashboard** updated with Model Complexity Index display and build timing metrics
- **ESLint configuration** modernised — flat config format with browser globals for webview JS, Node globals for scripts, vendor files ignored, type-checked TypeScript linting

### Fixed

- **ESLint errors in browser JS** — added proper environment globals for `media/game/`, `media/webview/`, and `scripts/` files; ignored third-party vendor bundles and `.venv` directory

## [0.21.0]

### Added

- **LSP model provider** (`src/providers/lspModelProvider.ts`) — sends `sysml/model` requests to the language server for structured model data
- **Model type definitions** (`src/providers/sysmlModelTypes.ts`) — shared TypeScript types for elements, relationships, and model statistics
- **Model Dashboard panel** (`src/panels/modelDashboardPanel.ts`) — webview dashboard showing model statistics and build timing
- **Go-to-Definition for library imports** — navigate to standard library definitions from import statements
- **`modelBuildTimeMs` timing metric** — real ANTLR parse time from the LSP server, reported consistently across status bar, dashboard, and output log

### Changed

- **Architecture: complete migration to LSP-only model** — visualization panel and model explorer now use `sysml/model` LSP requests instead of the in-extension ANTLR parser; the extension no longer bundles any parser, resolver, or library code
- **Visualization panel refactored** (`src/visualization/visualizationPanel.ts`) — rebuilt to consume LSP model data directly
- **Model Explorer refactored** (`src/explorer/modelExplorerProvider.ts`) — uses LSP model provider instead of in-extension parser
- **Extension activation refactored** (`src/extension.ts`) — streamlined for LSP-only architecture

### Fixed

- **LSP cold-start race condition** — model explorer and visualization now wait for the server to be ready
- **Filename encoding in logs** — spaces in filenames are properly handled

### Removed

- **In-extension ANTLR parser** (`src/parser/`) — `antlrSysMLParser.ts`, `sysmlParser.ts`, `parserWorker.ts`, `parserWorkerHost.ts`, `libraryIndexer.ts`, `vscodeMock.ts`, and `generated/` directory
- **Semantic resolver** (`src/resolver/`) — `resolver.ts`, `diagnostics.ts`, `types.ts`, `index.ts`
- **Library service** (`src/library/`) — `service.ts`, `cacheManager.ts`, `compiler.ts`, `types.ts`, `index.ts`
- **Grammar files** (`grammar/`) — `SysMLv2Lexer.g4`, `SysMLv2Parser.g4`
- **`sysml.library/` directory** — standard library files now bundled in the LSP server
- **`antlr4` runtime dependency**

## [0.20.0]

### Fixed

- **Comprehensive keyword validator fix**: eliminated ~100 false-positive "Unexpected identifier where a SysML keyword was expected" diagnostics by adding missing tokens to `NAME_PRECEDING_KEYWORDS` — covers KerML elements, annotations, control nodes, reference-preceding keywords, succession/flow tokens, relationship keywords, modifiers, visibility keywords, and punctuation (e.g. `attribute redefines`, `<'short-name'> identifier`, `exhibit`, `perform`, `include`, etc.)

### Changed

- Updated `sysml-v2-lsp` dependency from 0.1.6 to 0.1.7

## [0.19.0]

### Added

- **Semantic validation for enum literals**: warns when enumeration members inside `enum def` are missing the required `enum` keyword prefix (e.g. bare `condenser;` → should be `enum condenser;`)
- **Missing import detection**: warns when standard-library types (`String`, `Integer`, `Boolean`, `Real`, `Natural`, `Number`, `Complex`) are used without the corresponding `import ScalarValues::*` (or `NumericalValues::*`) statement, with a suggested fix
- **Semantic diagnostics surface in Problems panel**: resolver warnings (enum keyword, missing imports, unresolved types) now appear as VS Code diagnostics alongside LSP diagnostics
- Enumeration literals are now properly extracted into the structural diagram data (previously always empty)

### Fixed

- MCP / Visualizer parser alignment: the extension's semantic resolver now detects issues that the MCP `parse` / `validate` tools miss (permissive ANTLR grammar accepts `ENUM?` optional), preventing the false-confidence loop where MCP reports 0 errors but the visualizer shows "Parse Error"
- `sysml.validateModel` command now runs the full semantic resolution pass instead of only showing LSP diagnostic count

### Changed

- Updated `sysml-v2-lsp` dependency from 0.1.5 to 0.1.6

## [0.18.0]

### Added

- RC car sample model (`samples/rc-car.sysml`) — 540-line SysML v2 example with activity, sequence, and state machine diagrams

### Fixed

- MCP server registration: replaced broken `require('sysml-v2-lsp')` with direct path resolution — fixes "Tried to use SysML v2 tools but was blocked" in Copilot agent mode
- Removed duplicate MCP server definitions from `.vscode/settings.json`, `.vscode/mcp.json`, and `samples/.vscode/` that caused two servers to appear in the debug host

### Changed

- Updated `sysml-v2-lsp` dependency from 0.1.4 to 0.1.5
- MCP server now registered programmatically by the extension only (single `sysml-v2-mcp` provider)

## [0.17.0]

### Added

- Language Server Protocol (LSP) integration via the [`sysml-v2-lsp`](https://www.npmjs.com/package/sysml-v2-lsp) package — all language intelligence features (diagnostics, completions, hover, go-to-definition, references, rename, formatting, code actions, semantic tokens, CodeLens, inlay hints, type/call hierarchy, document symbols, folding ranges, selection ranges, workspace symbols) now provided by the language server
- New LSP client module (`src/lsp/client.ts`) managing server lifecycle over IPC transport
- `sysml.restartServer` command to restart the language server on demand
- Configuration settings: `sysml.trace.server` (off/messages/verbose), `sysml.maxNumberOfProblems`, `sysml.library.path`
- New test suite `lspClient.test.ts` covering LSP diagnostics, hover, document symbols, and completions

### Changed

- Extension architecture: language features delegated to LSP server instead of in-extension providers
- Local ANTLR parser retained only for visualization panel and model explorer tree view
- `parseSysMLDocument()` simplified — parse gate mechanism and inline validation removed
- `validateModel` command now reports `vscode.languages.getDiagnostics()` count from the LSP server
- `deactivate()` now stops the LSP client
- Updated `ARCHITECTURE.md` to reflect LSP client/server architecture

### Removed

- In-extension provider registrations: `SysMLFormatter`, `SysMLDefinitionProvider`, `SysMLDocumentSymbolProvider`, `SysMLCompletionProvider`, `SysMLCodeActionProvider`, `SysMLValidator`
- `LibraryService` initialization from extension activation (LSP handles library resolution)
- `getLibraryService()` export from extension module
- Test files for removed providers: `formatter.test.ts`, `navigation.test.ts`, `validator.test.ts`

## [0.16.0]

### Changed

- Extracted grammar generation pipeline into standalone [sysml-v2-grammar](https://github.com/daltskin/sysml-v2-grammar) repository
- Grammar files now downloaded from release artifacts via `make grammar` / `npm run grammar:download`
- Parser grammar renamed from `SysMLv2.g4` to `SysMLv2Parser.g4` (aligned with upstream repo)
- Removed redundant `antlr:copy-tokens` build step — tokens file now included in grammar release
- Removed `make debug-elk` target — use `npm run debug:elk` directly if needed

### Removed

- 19 orphaned renderer files and associated view model types
- 6 dead test files for removed renderers
- Python-based grammar generation scripts (`scripts/grammar/`)

## [0.15.0]

### Added

- Worker thread for ANTLR parsing — heavy lexer/parser/visitor work now runs off the extension host thread, eliminating ~4s UI freezes on large files
- `parseAsync()` method on `SysMLParser` with automatic fallback to synchronous parsing if the worker is unavailable
- 300ms debounce on document change events to avoid parse-per-keystroke

### Fixed

- Cytoscape SVG plugin registered twice — removed duplicate `cytoscape.use()` calls; UMD bundles already self-register on script load
- Removed unsupported `<meta http-equiv>` cache tags from visualization webview HTML (stripped by VS Code sandbox)
- Release workflow now installs Java and downloads the ANTLR jar so `vscode:prepublish` succeeds in CI

## [0.14.0]

### Added

- BNF-based grammar generation pipeline from official OMG SysML v2 KEBNF spec
- SLL prediction mode with DFA cache reuse for faster parsing
- `Clear Parse Cache` command
- Parse-error diagnostics from ANTLR4
- Centralised parse entry point with cancellation and progress notifications
- 12 targeted grammar fixes for spec ambiguities

### Changed

- Migrated from `antlr4ts` to official `antlr4` runtime (v4.13.2)
- Parser and lexer grammars regenerated from spec
- Validator rewritten with two-phase semantic resolution approach

### Fixed

- State transition source/target extraction
- Subclassification extraction from definition declarations
- Extension activation reliability
- TreeView node size & spacing improvements

## [0.13.0]

### Added

- ANTLR-based SysML v2 parser with full grammar support
- Interactive diagram visualizations (BDD, IBD, Activity, Sequence, State, Use Case)
- Model Explorer tree view
- Code formatting and validation
- Go-to-definition and symbol navigation
- Completion provider with context-aware suggestions
- Standard SysML v2 library support
- D3.js and Cytoscape.js based rendering

### Changed

- Improved syntax highlighting coverage

### Fixed

- Initial release stability improvements

## [0.12.0]

### Added

- Configurable export resolution for diagram PNG export
- PNG export scale options (1×, 2×, 4×)

### Fixed

- Tree view export rendering issues

## [0.10.0]

### Added

- IntelliSense completion provider for SysML keywords and element references
- Multi-selection support in visualization commands
- Enhanced element navigation from diagrams

### Changed

- Improved validator with better duplicate detection and reference handling
- Nested action validation and visualization support

## [0.7.0]

### Added

- Fork and join node support in activity diagram parsing and rendering

## [0.6.0]

### Added

- Model Explorer registered as command palette entry (`SysML: Explorer`)

## [0.5.0]

### Added

- Keyword validation with typo detection and quick-fix suggestions
- CI workflow for automated testing
- Release workflow for automated VSIX packaging and publishing

## [0.4.0]

### Added

- Inline editing for element names in diagram views
- Enhanced element navigation from visualization panels
- Visualization interaction tests

### Changed

- Replaced `nyc` with `c8` for code coverage

## [0.3.1]

### Fixed

- Spurious re-render on first resize observer callback

## [0.3.0]

### Added

- Toggle for category headers in General View

### Changed

- Reduced debounce times for improved responsiveness
- Optimised update logic in visualization panel

## [0.2.1]

### Changed

- README screenshots and video assets updated to WebP format

## [0.2.0]

### Added

- Compact UI styling for buttons, menus, and toolbar
- Dropdown interaction improvements

### Changed

- Document loading performance improved with debounced parsing

### Fixed

- Release workflow conditional check for marketplace publishing

## [0.1.0]

### Added

- Initial release
- SysML v2.0 syntax highlighting via TextMate grammar
- Regex-based parser with element extraction
- Interactive diagram visualizations (General View)
- Model Explorer tree view
- Basic code formatting
- Extension activation on `.sysml` files
