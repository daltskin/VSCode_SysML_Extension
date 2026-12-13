# Document-style diagrams (`src/diagram`)

Diagrams drawn to the graphical notation of the OMG SysML v2 specification
(Part 1, clause 8.2.3), styled entirely with CSS. They live beside the
existing visualizer (`src/visualization`, `media/diagram-runtime`) and share
no code with it, so upstream changes there merge cleanly.

Open one with **SysML: Open Diagram…** (editor title bar or command palette).

## Pipeline

```
sysml/model ─► model/ ─► views/ ─► layout/ ─► notation/scene ─► render/svg ─► CSS
             ModelIndex  DiagramGraph  ELK      Scene (shapes,   SVG with      themes +
             (qualified  (BNF          (ports,  markers, text)   semantic      user sheet
              names)      productions)  nesting)                  classes)
```

| Folder | Role |
|---|---|
| `model/` | `ModelIndex`: elements keyed by qualified name, typing, specialization, subsetting, redefinition, inherited features, connections and flows. |
| `views/` | `ViewSpec` (declared `view` usages and the automatic views of Table 34) and the view builders that produce a `DiagramGraph`. Every node, compartment, port and edge carries its graphical BNF production name. |
| `notation/` | `catalogue.ts` (production → shape, corners, dashing, markers), `labels.ts` (name compartments and compartment rows in textual notation), `scene.ts` (graph + layout → scene). Notation is decided here and only here. |
| `layout/` | Text measurement, ELK layered layout with ports and nesting, orthogonal routing, line jumps (8.2.3.1). |
| `render/` | Scene → SVG. Geometry, dashing, classes and `data-*` attributes only, no colours or fonts. |
| `host/` | VS Code side: one `DiagramPanel` per view, workspace model, settings, commands. |
| `webview/` | Browser side, bundled by `esbuild.diagram.mjs` to `media/diagram-v2/renderer.js`: measures text with the fonts the CSS gives, lays out, renders, pan/zoom, export. |

## Styling

The renderer decides *what* is drawn (shape, corners, markers, dashing, text);
CSS decides *how* it looks. Built-in themes are in `media/diagram-v2/themes`
(`base.css` + `document.css` / `omg-spec.css` / `dark.css`), chosen with
`sysml.diagrams.theme`. A workspace stylesheet (`sysml.diagrams.stylesheet`,
e.g. `.sysml/diagrams.css`) is applied on top and reloaded on save:

```css
/* Company profile */
.sysml-diagram {
    --sysml-font-family: "Arial", sans-serif;
    --sysml-header-structure: #dde7f3;
    --sysml-frame-tab-fill: #f2f2f2;
}
/* Highlight parts annotated with #Safety */
.sysml-diagram .sysml-meta-Safety > .sysml-node-shape { stroke: #c00000; stroke-width: 2px; }
```

Useful classes: `sysml-def`, `sysml-usage`, `sysml-ref`, `sysml-kind-<kind>`,
`sysml-<production>`, `sysml-category-<category>`, `sysml-meta-<Metadata>`,
`sysml-edge--<production>`, `sysml-marker--hollow|filled|open`,
`sysml-text-kw` (keywords in rows), `sysml-line--<role>`. Custom properties
that change layout (`--sysml-node-padding-x`, `--sysml-node-spacing`,
`--sysml-layer-spacing`, `--sysml-port-size`, …, see `layout/metrics.ts`) are
read before layout. Exported SVG embeds the active stylesheets.

## Tests and tools

| Command | What it does |
|---|---|
| `npm run test:unit` | Includes `diagramNotation.test.ts` (one test per specification table row, against fixtures) and `diagramLayout.test.ts` (layout properties, SVG/CSS separation, BNF coverage). |
| `npm run test:diagram-themes` | Runs the webview in Chromium/Edge: every theme keeps the notation, a user stylesheet changes measured sizes, export embeds CSS. |
| `npm run fixtures:update [name]` | Re-captures `src/test/fixtures/notation/*.lsp.json` from the language server. |
| `npm run notation:sheet -- --release <SysML-v2-Release checkout>` | Writes `out/notation-sheet/index.html`: every fixture rendered next to its specification row and the graphical BNF figures of the productions it uses. |
| `npm run preview:diagrams -- <folder>` | Serves the webview page at http://127.0.0.1:47820/ for a folder of SysML files, without VS Code. |

A fixture is a `.sysml` file whose first line names its specification row,
`// spec: Table 9 | Part with Ports | p. 59`, and which declares the view to render.

## Language server data gaps (sysml-v2-lsp 0.50.0)

Worked around in `model/modelIndex.ts` unless noted:

- `resolvedTypes.features` omits inherited features: computed from the specialization graph.
- `partType` is overloaded with subsetting and specialization targets: typing comes from `typing` relationships.
- `declaredName` is null for features named by reference (`perform action2;`): shown as the reference.
- `variant` is not flagged: inferred from a variation owner.
- Binding connectors (`bind a = b;`) are not reported. **Not yet worked around.**
- Metadata usages report names only (`metadataAnnotations`), not values, so the view's title block cannot show `@ProjectInfo { author = … }` values yet.
- `entry`/`do`/`exit` actions are reported as plain `perform action`; transition guards and effects are missing (needed for State Transition views, phase 4).
