# SysML v2 Diagrams for VS Code

Code-first SysML v2 modelling in Visual Studio Code: write the model as text and get
professional, standard-conforming diagrams beside it. The diagrams follow the graphical
notation of the OMG SysML v2 specification (clause 8.2.3) and are styled with CSS, so a
company look is a stylesheet away.

This is a fork of [daltskin/VSCode_SysML_Extension](https://github.com/daltskin/VSCode_SysML_Extension).
Its language intelligence comes from a fork of the [sysml-v2-lsp](https://github.com/anwestm/sysml-v2-lsp)
language server, bundled with the extension.

![SysML v2.0](https://img.shields.io/badge/SysML-v2.0-blue) ![VS Code Extension](https://img.shields.io/badge/VS%20Code-Extension-green) ![License: MIT](https://img.shields.io/badge/License-MIT-yellow)

![General View of the vehicle model in the document theme](assets/general_view.png)

## Getting started

The fork is not published to a marketplace. Build and install it from source:

```bash
npm install
npm run package:install     # builds sysml-v2-support-<version>.vsix and installs it
```

Or build the package with `npm run package` and install it with **Extensions › ⋯ › Install from VSIX…**.
A packaged `.vsix` is also attached to each [release](https://github.com/anwestm/VSCode_SysML_Extension/releases). It needs VS Code 1.91 or later
(the MCP server for chat agents, 1.101 or later) and works offline: the language server and the SysML
standard library are bundled.

The fork has its own extension id, `anwestm.sysml-v2-support`, so the Marketplace never updates it with the
original *SysML v2.0 Language Support* (`JamieD.sysml-v2-support`). The two share commands, settings and the
`sysml` language and cannot run together: while the original is enabled, the fork stays off and says so.
Disable or uninstall the original and reload the window.

Open a folder with `.sysml` or `.kerml` files and click the **SysML** icon in the activity bar.
**Help › Welcome › Walkthroughs › Get started with SysML v2 diagrams** takes you through the
workflow below with the samples in [`samples/`](samples).

```sysml
package MySystem {
    part def Vehicle {
        attribute mass : Real;
        port fuelIn : FuelPort;
    }
    port def FuelPort;
    part car : Vehicle;
}
```

## Workflow

1. **Write the model** in a `.sysml` file, with completion, validation and navigation from the language server.
2. **See it as you write.** Press **Ctrl+K V** (Cmd+K V), or click the diagram button in the editor title bar.
   A live diagram opens beside the editor. It shows the innermost element at the cursor that has a
   diagram of its own (a package, a part with parts or ports, an action with subactions, a state with
   substates) and follows the cursor; **Lock** keeps the current view in its own tab.
3. **Browse the diagrams** in the **Diagrams** view: the views declared in the model and an automatic
   view of every package, part, action and state with a diagram of its own. Double-click a node to open the
   diagram of what is inside it, and go back with **Alt+←**.
4. **Pick the kind of diagram.** An element is shown in its standard view (SysML v2 Table 34: General View
   for a package, Interconnection View for a part, Action Flow View for an action, State Transition View for
   a state). The kind list in the diagram's toolbar, or **Show Diagram As…** (the Diagrams view, a node's
   context menu), shows it as another kind, such as a part definition as a General View; the choice is kept
   for the element in the live diagram, the Diagrams view and on drilling down.
5. **Save a view.** **Create View…** writes a `view` usage with `expose` members into the model, so the
   diagram is part of the model, appears in the Diagrams view and is versioned with it.
5. **Tidy the layout.** Fine-tune the diagram by hand; the model is not changed:
   - **Move** a node by dragging it. It snaps to the grid; hold **Alt** to place it freely. The arrow
     keys move the selected nodes by the grid, **Shift**+arrow by one pixel.
   - **Resize** a node with the handles of the selected node. It never gets smaller than its content.
   - **Move a port** along its node's border, or drop it on another side.
   - **Move a label**: an edge's name, a guard, a port's name.
   - **Shape an edge**: click it and drag the grips on its segments.
   - **Select several** with **Shift**+click or **Shift**+drag on the background, then line them up,
     space them out or size them alike with **Arrange** (toolbar or context menu).
   - **Hide from View** (context menu) leaves an element out of this view; **Show Hidden** brings it back.
   - **Undo** and **Redo** with **Ctrl+Z** and **Ctrl+Shift+Z**, or the toolbar.

   Everything is saved in a layout file beside the model (`Camera.sysml.layout.json`) that you commit with
   it. What you placed stays put when the model changes. **Reset Diagram Layout** returns to the automatic
   layout; **Reset Position**, **Reset Route** and **Reset Label Position** undo one placement.
6. **Export** a diagram as SVG or PNG from its toolbar, or every declared view at once with
   **Export All Diagrams as SVG…**. Diagrams can also be embedded in Markdown.

## The SysML sidebar

| View           | Shows                                                                                                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Model**      | Packages and elements of every file in the workspace, grouped by file or by package. The inline button opens an element's diagram.                                                                                                                         |
| **Diagrams**   | Declared views, grouped by package, and the automatic views (SysML v2 Table 34). It selects the view of the active diagram tab. The title bar has **Open Live Diagram**, **Create View…**, **Open Diagram…** and **Export All Diagrams as SVG…**.             |
| **Properties** | The element at the cursor, or the node clicked in a diagram, drawn like a diagram node: its keyword and name, general facts, typing, specialization, subsetting and redefinition, its feature compartments and where it is used. Every name is a link. |

![Properties view in the light and dark themes](assets/properties_view.png)

The status bar shows `SysML ✓` when the model is valid, or the number of problems; click it to open the
Problems panel. Its tooltip has the file, element count and Model Complexity Index.

## Diagrams

Five of the SysML v2 standard views are drawn: General, Interconnection, Action Flow, State Transition and
Sequence. Each is available for an element (the automatic views), for a `view` usage in the model (with its
`expose` members and `filter`), and in Markdown. A `view` typed by one of the other three (GridView, BrowserView,
GeometryView) is drawn as a General View, a BrowserView as a tree, and its frame says so.

<table>
<tr>
<td align="center"><strong>General View</strong> (Tables 4, 9, 25)<br><a href="assets/general_view.png"><img src="assets/general_view.png" width="420" alt="General View with part definitions, compartments and specialization"></a></td>
<td align="center"><strong>Interconnection View</strong> (Tables 9–11)<br><a href="assets/interconnection_view.png"><img src="assets/interconnection_view.png" width="420" alt="Interconnection View with nested parts, ports and connections"></a></td>
</tr>
<tr>
<td align="center"><strong>Action Flow View</strong> (Tables 14, 15)<br><a href="assets/action_flow_view.png"><img src="assets/action_flow_view.png" width="420" alt="Action Flow View with parameters on the boundary and successions"></a></td>
<td align="center"><strong>State Transition View</strong> (Table 17)<br><a href="assets/state_view.png"><img src="assets/state_view.png" width="420" alt="State Transition View with entry action and transitions"></a></td>
</tr>
</table>

- **Notation from the specification.** Definitions have square corners and usages rounded ones; references
  are dashed. The name compartment has the keyword (`«part def»`) and `name : Type [mult]`. Feature
  compartments have italic titles and bold keywords, with `^` for inherited features. Ports sit across the
  border with direction glyphs, connections, bindings, flows, successions and transitions use the markers
  and labels of the representative notation tables, and every diagram is framed with its view name. The
  conformance tests check each supported row of the tables; see [`src/diagram/README.md`](src/diagram/README.md).
- **Layout.** ELK lays out nested nodes, ports and lanes; edges are drawn with right angles and line jumps
  where they cross. Nodes you place yourself are kept in the layout file.
- **Navigation through large models.** As with call behaviour actions in SysML v1 tools, split a large flow
  into actions typed by action definitions (`action brake : Brake;`). A node with a diagram of its own
  carries a rake mark; double-click it to open that diagram. Its context menu has **Open Definition
  Diagram**, **Open Element Diagram** and **Show Usages…**, and the breadcrumb under the toolbar leads back
  to the owners. The same holds for states and parts.
- **Sequence View.** An occurrence or part with messages (`message request of Req from client.e1 to server.e2;`)
  gets a Sequence View: a lifeline per part, messages in order, and successions between events as dashed
  arrows.
- **Use cases, send and accept actions, flows on connections.** Actors are stick figures, subjects and
  actors are linked to their use case, and `include use case` is an «include» arrow. Send and accept
  actions carry their flag and what they send or accept (`req to server`, `scene : Scene via viewPort`),
  also as `entry send …` / `do accept …` in a state. A flow between the same ports as a connection is an
  arrowhead on that connection, with its payload in the label.
- **Assign, if and loop actions.** The Action Flow View draws all of the specification's Table 15:
  «assign» nodes, «loop» nodes with their while or until condition, for iterator and loop body (drawn as a
  flow of its own inside the loop, or as text with `sysml.diagrams.actionBodies`), «if» nodes
  with their condition and then and else bodies, payload pins on send and accept actions, and parameters
  bound by their values (`in item scene = trigger.scene;`) as `=` bindings, also to ports of exposed parts.
- **Connections, interfaces, allocations.** A connection definition whose end definitions are shown is a
  line between them, with its name, and each end's role name and multiplicity (an arrow for one with a
  source and a target end); one with three or more ends is a dot with a segment to each. Ends are listed
  under *ends*, interfaces and connections with what they connect (`connect pa to pb`), allocations as
  dashed «allocate» arrows or under *allocations* (`allocate a to b`), flows under *flows*
  (`flow1 of Item from a to b`). An action lists who performs it under *performed by*, a state who exhibits
  it under *exhibited by*.
- **Validation.** Elements with errors from the language server are marked in the diagram.

### Themes and your own CSS

The renderer decides what is drawn (shapes, corners, markers, dashing, text); CSS decides how it looks.

| Setting                     | Default      | Description                                                                                                       |
| --------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `sysml.diagrams.theme`      | `"document"` | Built-in stylesheet: `document` (light, for documents), `omg-spec` (black and white, as in the specification), `dark` |
| `sysml.diagrams.stylesheet` | `""`         | CSS file applied on top of the theme, e.g. `.sysml/diagrams.css`, relative to the first workspace folder         |

```css
/* .sysml/diagrams.css */
.sysml-diagram {
  --sysml-font-family: "Arial", sans-serif;
  --sysml-header-structure: #dbe7f3;   /* header band of parts and ports */
  --sysml-frame-line: #00305e;
}
```

Fonts and sizes are measured, so a larger font gives larger nodes. **Reload Diagrams and Stylesheets** picks
up changes, and exported SVGs embed the stylesheet. The variables are listed in
[`src/diagram/README.md`](src/diagram/README.md#styling).

### Diagram settings

| Setting                                | Default | Description                                                                         |
| -------------------------------------- | ------- | ----------------------------------------------------------------------------------- |
| `sysml.diagrams.lineJumps`             | `true`  | Draw a small semicircle where a line crosses another (clause 8.2.3.1)              |
| `sysml.diagrams.snapGrid`              | `10`    | Grid in pixels that dragged nodes snap to; `0` for none. Hold **Alt** to place freely |
| `sysml.diagrams.actionBodies`          | `graphical` | How a loop's body is drawn in the Action Flow View: as a flow inside the loop, or `textual` |
| `sysml.diagrams.showInheritedFeatures` | `true`  | List inherited features, prefixed with `^`, in compartments                         |
| `sysml.diagrams.qualifiedNames`        | `short` | `short`: names without their namespaces (`A::B::Engine` → `Engine`); `full`: qualified as in Table 4 |
| `sysml.diagrams.layoutDirection`       | `down`  | `down`: top to bottom (fits a document page), `right`: left to right, `auto`: by kind of diagram. Ports stay on the sides of their boxes |
| `sysml.diagrams.spacing`               | `normal` | `compact`, `normal` or `spacious` room between boxes and layers |
| `sysml.diagrams.maxCompartmentRows`    | `0`     | Rows per compartment before a `…` row; `0` shows all |
| `sysml.diagrams.wrapLongFlows`         | `false` | Break long chains into rows or columns, like text on a page |
| `sysml.diagrams.packUnconnected`       | `true`  | Pack boxes not connected to each other in rows instead of one long row |
| `sysml.diagrams.aspectRatio`           | `0.7`   | Width over height wrapping and packing aim for (`0.7` A4 portrait, `1.4` landscape) |

The diagram toolbar's direction list gives one view its own direction, kept in its layout file beside the model so it is
committed with it. Changing it lets go of what was placed by hand in that view (**Undo** brings it back). For diagrams
going into documents, `down` with `compact` spacing and `short` names gives narrow diagrams that fit a page.

## Diagrams in Markdown

Use `sysmlv2-view` fences in VS Code's built-in Markdown preview. Model paths are relative to the saved
Markdown document and must stay inside a workspace folder.

````markdown
```sysmlv2-view
model: ../samples/Camera Example/camera-ibd.sysml
view: CameraSystemAssembly
```
````

`model` is required. `view` is optional and is one of:

- a **view usage** declared in the model, with its `expose` members and filters (qualify an ambiguous name
  as `Package::View`);
- an **element**, shown in its standard view (`view: SmartHome`);
- a **standard view kind**: `GeneralView` (the whole file, also the default), `InterconnectionView`,
  `ActionFlowView` or `StateTransitionView`, for the first element of the file that has one.

Diagrams are drawn with the same renderer as the diagram editor, in the document theme. For GitHub or PDF
workflows, run **SysML: Export Markdown Diagrams to SVG** from the Markdown editor to save a copy with SVG
images instead. Try [the sample document](samples/markdown-views.md).

<a href="assets/markdown_preview.png"><img src="assets/markdown_preview.png" width="640" alt="Markdown preview with a declared view and an element in its standard view"></a>

## Analysis

The **SysML Analysis** submenu in the editor and Explorer context menus, and the Model view's **⋯** menu,
open three tools that share the look of the diagrams.

### Model Workbench

Run **SysML: Open Model Workbench** (also in the Model and Diagrams views' menus). It works on the same model as the diagrams, every model file of the workspace, and starts scoped to the file or package it was opened from.

<a href="assets/model_workbench.png"><img src="assets/model_workbench.png" width="640" alt="Requirements table in the Model Workbench"></a>

| View          | Supported workflow                                                                                                                             |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Requirements  | Edit identifiers, requirement text, and a single usage type; create definitions or typed usages; inspect satisfaction and verification counts. |
| Elements      | Edit identifiers, documentation, single typing, and multiplicity on supported simple declarations.                                             |
| Relationships | Create, retarget, or delete explicit `satisfy`, `verify`, and `dependency` links.                                                              |
| Traceability  | Inspect requirement coverage or dependency links; toggle cells through an edit preview; filter uncovered targets; export CSV.                  |

<a href="assets/traceability_matrix.png"><img src="assets/traceability_matrix.png" width="640" alt="Satisfaction matrix showing uncovered requirements"></a>

File, package, and search filters narrow the tables; matrix filters narrow target rows while source columns include every file. Coverage reflects resolved links in the model files, not inherited semantics. Requirement text cells grow as you write.

Edits are staged until **Review changes** and **Apply changes**. A batch is applied as one VS Code workspace edit, leaving documents unsaved. Use the source editor's normal Undo/Redo and Save commands. Changes elsewhere invalidate stale previews; pending table changes must be reviewed or discarded before other editing operations. Editing requires a trusted workspace and writable destination files.

#### Spreadsheet Paste

**Bulk paste** accepts comma-separated CSV or tab-separated spreadsheet text with a header row, including quoted commas and multiline cells. Choose an operation and, for new requirements, a destination file/package.

| Operation                | Accepted column headers                                                    |
| ------------------------ | -------------------------------------------------------------------------- |
| Create requirements      | `name`, `identifier`, `documentation`, `typeName`, `definition`            |
| Create relationships     | `kind`, `source`, `target`                                                 |
| Update existing elements | `qualifiedName`, `identifier`, `documentation`, `typeName`, `multiplicity` |

For creation, `name` is required; omitted fields default to empty, and `definition` is `true` or `false` (default `false`). A `typeName` must identify a requirement definition in a loaded file. Relationship kinds are `satisfy`, `verify`, and `dependency`; endpoints and update rows use unique loaded qualified names. Omit an update column to leave it unchanged; an empty cell clears that field. Batches are limited to 500 rows and 1 MB and rejected without partial edits when validation fails.

```csv
name,identifier,documentation,typeName,definition
minimumRange,REQ-001,"Travel at least 100 km, fully charged.",Mobility::RangeSpecification,false
```

CSV export includes the complete filtered view, not just the current page, and neutralizes spreadsheet formula prefixes. Element exports can be pasted using **Update existing elements**; matrix exports are for reporting, not reimport.

#### Editing Boundaries

The workbench preserves source as the authority. It edits simple named declarations and leading `doc` comments, not arbitrary expressions, specializations, or every SysML/KerML construct. Advanced declarations remain available for source navigation. Names are not editable: workspace-wide reference-safe rename is not part of this feature.

Use a row's trash action to remove a requirement, element, or explicit relationship. Review the source preview and confirm **Delete**; no source changes occur until confirmation. Removing a container also removes its nested declarations and relationships. Known satisfaction, verification, or dependency links outside the deleted declaration must be removed first, including links to its children. Other references, such as type usages or references in unloaded files, are not checked automatically; review diagnostics after deletion. Deletion uses the same version-checked, undoable workspace edit as other changes.

Satisfaction links originate from part usages and target requirement usages. Verification links originate from verification cases and are written inside a simple `objective`; advanced objective forms remain source-only. Named, multi-target, quoted-endpoint, or otherwise complex existing relationships may be shown as source-only and cannot be changed through matrix cells. Normal LSP diagnostics continue after applying edits; preview validation is not a full semantic proof of the model.

### Impact Analysis

Right-click an element (in the editor, a diagram, the Model or Diagrams view) and choose **Analyze Impact…**,
or press **Analyze Impact** in the Properties view. **SysML: Open Impact Analysis** opens the panel on the
element at the cursor. It runs fully locally, without AI credentials or cloud calls, on the same model as the
diagrams.

<a href="assets/architecture_explorer.png"><img src="assets/architecture_explorer.png" width="640" alt="Removal-impact analysis with a modeled containment trace and source-linked findings"></a>

| Question                                        | Evidence returned                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------ |
| What breaks if I remove this?                   | Contained declarations and potentially affected elements, with modeled relationship paths. |
| Show every requirement impacted by this element | Reachable requirements and their trace paths.                                              |
| Why does this connector exist?                  | Authored documentation and declared endpoints; missing rationale is reported explicitly.   |
| Show the shortest trace to implementation       | Fewest-link path from the selected need or requirement to a chosen implementation.         |

The subject follows the cursor, and a node clicked in a diagram; the pin button keeps the current one. The
elements an answer reaches are drawn as a diagram in the diagrams' notation and theme: containment ◆, the
Table 4 arrows for specialization and typing, connection lines, and dashed «satisfy», «verify» and
«dependency» arrows (at most 60 elements; the rest are listed). Click a finding to mark its trace, a node to
analyze that element, and use a finding's buttons to open it in source or in the diagram it appears in.
Source edits refresh the answer once the language server has re-parsed them.

Results use explicit relationships in loaded files, not every workspace reference, inherited behavior, or physical failure predictions. Traces can follow links in either direction, but not package containment. Unresolved links and missing rationale are reported, not guessed.

Try [samples/architecture-explorer.sysml](samples/architecture-explorer.sysml).

### Model Metrics

**SysML: Open Model Metrics** shows element counts, type and documentation coverage, the Model Complexity
Index (0–100) with its hotspots, and language-server timing and health.

<a href="assets/model_dashboard.png"><img src="assets/model_dashboard.png" width="560" alt="Model Metrics for the torch model"></a>

## Language support

`.sysml` files use the **SysML** language mode; `.kerml` files use **KerML**.
Both modes share highlighting, editor configuration and model tooling. The selected
language mode is sent unchanged to the language server, including manual language-mode
overrides and untitled documents. SysML-specific snippets remain in SysML mode.

| Feature                 | Description                                                                                                                                                                      |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Syntax Highlighting** | Full support for SysML v2.0 keywords, operators, and constructs via TextMate grammar and semantic tokens                                                                         |
| **Standard Library**    | Built-in OMG standard library (Kernel, Domain, Systems libraries)                                                                                                                |
| **Completions**         | Context-aware auto-complete with trigger characters (`.`, `:`, space)                                                                                                            |
| **Hover**               | Type information and documentation on hover                                                                                                                                      |
| **Formatting**          | Smart indentation and code formatting (document and range)                                                                                                                       |
| **Validation**          | Real-time syntax and semantic checking with VS Code Problems panel integration                                                                                                   |
| **Navigation**          | Go to Definition (including standard library imports), Find References, Document Symbols, Workspace Symbols, Breadcrumbs                                                         |
| **Rename**              | Rename symbols with linked editing support across references                                                                                                                     |
| **Code Actions**        | Quick fixes for common issues                                                                                                                                                    |
| **Code Lens**           | Reference counts shown above definitions                                                                                                                                         |
| **Folding**             | Collapsible regions for blocks and nested structures                                                                                                                             |
| **Selection Ranges**    | Smart expand/shrink selection                                                                                                                                                    |
| **Signature Help**      | Parameter hints for action/calc invocations                                                                                                                                      |
| **Document Links**      | Clickable import paths that navigate to the target                                                                                                                               |
| **Type Hierarchy**      | View supertypes and subtypes of definitions                                                                                                                                      |
| **Call Hierarchy**      | Trace incoming and outgoing action/state invocations                                                                                                                             |
| **Inlay Hints**         | Inline type annotations next to identifiers (opt-in, off by default)                                                                                                             |
| **Snippets**            | 29 code snippets for rapid scaffolding (`partdef`, `part`, `package`, `attrdef`, `portdef`, `actiondef`, `statedef`, `reqdef`, `enumdef`, `connect`, `flow`, `import`, and more) |

A built-in [Model Context Protocol](https://modelcontextprotocol.io/) server gives Copilot agent mode
access to the model.

### Workspace Support

Opening a folder or multi-root workspace automatically pre-parses `.sysml` and `.kerml` files in the background, without opening model editors. This enables:

- **Cross-file navigation** — Go to Definition, Find References, and Rename work across all files in the workspace
- **A workspace-wide Model view and Diagrams view** — elements and views from every file, in the Model view grouped by file or by package
- **Background pre-parsing** — automatic for folders and saved workspaces via `sysml.workspace.preloadOnOpen` (default: `always`)
- **Directory exclusions** — `sysml.scan.skipDirectories` uses exact directory names. Its defaults skip dependency, build, test, and temporary directories; a custom list replaces these defaults.

Set `sysml.workspace.preloadOnOpen` to `workspaceOnly` for saved workspaces only, or `never` for lazy parsing when files are opened. Restart the language server after changing preload or scan settings.

## Commands

All commands are in the **SysML** category of the command palette (Ctrl+Shift+P).

| Command                             | Description                                                              |
| ----------------------------------- | ------------------------------------------------------------------------ |
| `Open Live Diagram to the Side`     | Diagram of the element at the cursor, following the cursor (Ctrl+K V)    |
| `Lock Live Diagram`                 | Keep the live diagram's view in its own tab                              |
| `Open Diagram…`                     | Pick a declared or automatic view of the current file                    |
| `Show Diagram As…`                  | Show the active diagram's element as another kind of diagram            |
| `Create View…`                      | Write a `view` usage exposing chosen elements into the model             |
| `Diagram: Back` / `Diagram: Forward` | Diagram history (Alt+← / Alt+→)                                         |
| `Export Diagram as SVG` / `as PNG`  | Export the active diagram                                                |
| `Export All Diagrams as SVG…`       | Write every declared view to a folder                                    |
| `Export Markdown Diagrams to SVG`   | Save a portable Markdown copy with adjacent SVG diagrams                 |
| `Reset Diagram Layout`              | Forget the placed positions of the active view                           |
| `Reload Diagrams and Stylesheets`   | Re-read the theme and custom stylesheet                                  |
| `Refresh Diagrams`                  | Rebuild the Diagrams view                                                |
| `Show Model`                        | Reveal the Model view                                                    |
| `Refresh Model`                     | Reload the model from the language server                                |
| `Toggle Model Grouping (File / Package)` | Group the Model view by file or by package                          |
| `Open Model Workbench`              | Requirement and element tables, relationships, traceability             |
| `Analyze Impact…`                   | What breaks if the element at the cursor is removed, drawn as a diagram  |
| `Open Impact Analysis`              | Impact Analysis, following the cursor                                    |
| `Open Model Metrics`                | Statistics, coverage and complexity                                      |
| `Validate Model`                    | Run validation on the current file                                       |
| `Format Document`                   | Format the current file                                                  |
| `Show Type Hierarchy` / `Show Call Hierarchy` | Supertypes and subtypes, incoming and outgoing invocations     |
| `Cancel Active Operations`          | Cancel running model operations and background loads                     |
| `Clear Parse Cache`                 | Flush server caches and re-parse the active file                         |
| `Restart Language Server`           | Restart the SysML language server                                        |
| `Report Issue`                      | Preview and file an issue in this fork's repository                      |

## Settings

The diagram settings are listed under [Diagrams](#diagram-settings).

| Setting                            | Default         | Description                                                                                                                             |
| ---------------------------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `sysml.validation.enabled`         | `true`          | Enable SysML model validation                                                                                                           |
| `sysml.validation.disabledCodes`   | `[]`            | Suppress individual diagnostic codes, e.g. `["missing-doc"]`; applies immediately to open documents                                     |
| `sysml.format.indentSize`          | `4`             | Number of spaces for indentation                                                                                                        |
| `sysml.library.path`               | `""`            | Path to SysML v2 standard library directory                                                                                             |
| `sysml.maxNumberOfProblems`        | `100`           | Maximum number of problems reported per file                                                                                            |
| `sysml.inlayHints.enabled`         | `false`         | Enable inlay hints (inline type annotations). May interfere with renaming — disable if you experience editing issues                    |
| `sysml.workspace.preloadOnOpen`    | `"always"`      | Control workspace pre-parsing: `always`, `workspaceOnly`, `never`. Restart the language server after changing this setting.             |
| `sysml.scan.skipDirectories`       | Server defaults | Exact directory names to exclude from automatic discovery and pre-parsing. Custom lists replace the defaults; `[]` disables exclusions. |
| `sysml.telemetry.enabled`          | `true`          | Allow usage and error telemetry when VS Code's telemetry settings permit it (see [Privacy](#privacy-and-telemetry))                    |
| `sysmlLanguageServer.trace.server` | `"off"`         | Traces communication between VS Code and the language server (`off`, `messages`, `verbose`)                                             |

### Resource Controls

Set a timeout or source-loading budget for model operations. Loading has no default size or file-count cap.

| Setting                           | Default | Applies To                                                                  |
| --------------------------------- | ------- | --------------------------------------------------------------------------- |
| `sysml.operations.timeoutSeconds` | `120`   | Operation timeout in seconds; `0` disables it                               |
| `sysml.modelLoading.budgetMiB`    | `0`     | Optional aggregate source-loading budget per operation; `0` means unlimited |

These settings apply to model tools and Markdown loading, starting with the next operation. The budget measures UTF-8 source bytes, not language-server memory. Limit errors name the setting to adjust; results are never silently truncated.

- **Progress:** operations lasting over 500 ms share a cancellable notification.
  **SysML: Cancel Active Operations** also cancels background loads.
- **Reuse:** switching views or closing files reuses the workspace model. Edits, file or
  workspace changes, relevant settings, and **Refresh Model** invalidate it.
- **Safety:** previews, spreadsheet batches, exports, and nesting retain internal guards.
  Path validation remains enforced.

Cancellation and timeouts do not stop the language server or interrupt synchronous work or committed writes. Cancelled Markdown exports may leave SVGs already written, but no final Markdown copy.

### Diagnostic Suppression

Set `sysml.validation.disabledCodes` to the codes you want to suppress. For example:

```json
{
  "sysml.validation.disabledCodes": ["missing-doc", "naming-convention"]
}
```

All currently supported codes are listed below and offered in VS Code Settings:

| Code                                | Diagnostic                                                |
| ----------------------------------- | --------------------------------------------------------- |
| `ambiguous-namespace-name`          | Declarations with an ambiguous name in the same namespace |
| `circular-specialization`           | A cycle in specialization relationships                   |
| `duplicate-definition`              | A duplicate definition                                    |
| `empty-enum`                        | An enumeration with no values                             |
| `incompatible-port-types`           | Connected ports with incompatible types                   |
| `invalid-constraint-body`           | An invalid constraint body                                |
| `invalid-multiplicity`              | Invalid multiplicity bounds                               |
| `invalid-redefinition-multiplicity` | A redefinition with incompatible multiplicity             |
| `missing-doc`                       | Missing documentation                                     |
| `naming-convention`                 | A name that does not follow the recommended convention    |
| `unresolved-constraint-reference`   | A constraint reference that cannot be resolved            |
| `unresolved-type`                   | A type reference that cannot be resolved                  |
| `unsatisfied-requirement`           | A requirement with no satisfaction relationship           |
| `unused-definition`                 | A definition that is not used                             |
| `unverified-requirement`            | A requirement with no verification relationship           |
| `view-no-scope`                     | A view with no scope                                      |

Codes are case-sensitive. Changes apply to open documents immediately; `[]` restores all diagnostics. Syntax errors and keyword-typo errors currently have no diagnostic code and cannot be suppressed with this setting.

## Development

```bash
npm install && npm run compile
npm run lint && npm run test:unit   # unit, notation-conformance and layout tests, no VS Code needed
npm test                            # integration tests in a downloaded VS Code
```

Run `make debug` to open the local extension in its dedicated samples workspace. In VS Code, select **Run Extension** and press **F5** to compile, launch the same workspace, and attach the Node debugger on `127.0.0.1:6008`. Development launches do not disable installed extensions.

On WSL, the launcher locates the Windows desktop `code` wrapper because the remote terminal's `code` command ignores extension-development arguments. Windows VS Code must be on the Windows `PATH`. Close any older Extension Development Host windows once before using this setup: VS Code otherwise reloads their old workspace. Stop the existing debug session before launching another one on port 6008.

The panels can be developed in a browser, against a real language server, without VS Code:

| Script                                 | Serves                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------ |
| `npm run preview:diagrams -- samples`  | Every view of the models in a folder, with themes, dragging and drill-down     |
| `npm run preview:markdown`             | `samples/markdown-views.md` rendered as in the Markdown preview                |
| `npm run preview:workbench`            | The Model Workbench                                                            |
| `npm run preview:architecture`         | Impact Analysis                                                                |
| `npm run notation:sheet`               | Each notation conformance case beside the matching figure of the specification |
| `npm run test:diagram-themes`          | CSS checks of every built-in theme in Chromium                                 |

The language server is the [anwestm/sysml-v2-lsp](https://github.com/anwestm/sysml-v2-lsp) fork, vendored
as a package. `npm run lsp:local` builds it from a sibling checkout; `npm run lsp:which` tells which build
is in use.

Note for when packaged as a VSIX, the extension registers its MCP server from the extension install path at activation time. A workspace `.vscode/mcp.json` is only a local development override (for example, to pin Copilot chat to a specific local server build).

### Running in the browser (vscode.dev)

The extension also runs as a **web extension** in browser-based VS Code such as
[vscode.dev](https://vscode.dev) and [github.dev](https://github.dev). In the
web build the language server runs as a **Web Worker** (via
`vscode-languageclient/browser`) with the SysML standard library bundled in, so
there is no Node.js dependency. The desktop build is unchanged and still runs
the server as a Node module over IPC.

```bash
make web        # build the web bundle and serve it locally like vscode.dev
make test-web   # run the web integration tests in a headless browser host
```

`make web` serves on port `3000` by default (override with `WEB_PORT`, e.g.
`make web WEB_PORT=3111`) and opens the `samples/` folder as the workspace.
Under the hood these wrap [`@vscode/test-web`](https://github.com/microsoft/vscode-test-web)
and the `npm run build:web` / `npm run test:web` scripts. The MCP server is
desktop-only and is automatically skipped in the web host.

### Privacy and Telemetry

Configured release packages can send optional telemetry following VS Code's telemetry permissions and the independent `sysml.telemetry.enabled` User setting (default `true`). Usage events include random installation/session IDs for feature-frequency and journey analytics, not model content, accounts or machine IDs. Disabling usage deletes the local installation ID. See [Privacy](PRIVACY.md) and the complete [event catalog](telemetry.json). `SysML: Report Issue` previews an editable report before any content is sent to GitHub.

Release packaging injects the public ingestion destination from the GitHub Actions
repository variable `SYSML_TELEMETRY_CONNECTION_STRING`; an absent or invalid value fails release packaging. Local builds without it remain disconnected. See the [telemetry infrastructure runbook](infra/README.md).

## License

MIT
