# Document-style diagrams (`src/diagram`)

Diagrams drawn to the graphical notation of the OMG SysML v2 specification
(Part 1, clause 8.2.3), styled entirely with CSS. They replace the original
Model Visualizer of the upstream extension.

Open one from the **Diagrams** view of the SysML side bar, with the live diagram (**Ctrl+K V**), or with **SysML: Open Diagram…** (editor title bar or command palette).

## Working with diagrams

- **Diagrams** (SysML side bar): the views declared in the model, grouped by package, and the automatic views (Table 34): a General View of each package, an Interconnection View of each part, an Action Flow View of each action, a State Transition View of each state and a Sequence View of each occurrence or part that owns messages (listed under it). Only elements with a diagram of their own are listed, by the same rule as the live diagram (`views/decomposition.ts` `hasOwnDiagram`). Click to open; the inline buttons open to the side or go to the source. The view of the active diagram tab is selected in the tree. Its title bar opens the live diagram, creates a view and, in **⋯**, exports every declared view as SVG to a folder (**Export All Diagrams as SVG…**).
- **Live diagram** (editor title button, **Ctrl+K V** / Cmd+K V, or *Open Live Diagram to the Side*): a tab beside the editor, marked **● Live** and titled `Live: …`, that shows the diagram of the element at the cursor and changes as the cursor moves, keeping the focus in the editor. It shows the innermost view declaration around the cursor, or else the innermost element with a diagram of its own (`views/decomposition.ts` `hasOwnDiagram`, `liveViewFor`): a package, an action with subactions, a part with parts or ports, a state with substates, an element that owns messages or whose kind was chosen (below). Inherited content counts only for an element directly in a package (`part sportsCar : Vehicle;`). A line such as `action sense;`, or a call `action brake : Brake;`, keeps the diagram around it and selects its element, so the diagram changes only on entering another element with a diagram of its own. Following the cursor leaves no Back/Forward history; after navigating in the live diagram (drill-down, breadcrumb, Back), it stays there until the cursor enters another element with a diagram of its own. A click in a diagram that moves the cursor is told by the position it moved to, so the live diagram does not change view however long the model takes to load. **Lock** (its toolbar, or *Lock Live Diagram*) keeps the view: the tab becomes an ordinary diagram and the next live diagram opens in a new tab. Ordinary tabs of the same view do not take its place.
- **One tab per view**, titled with the view's name; opening a view that is already open shows its tab. Diagrams update as the model is edited, keeping zoom and position.
- **Click** an element to go to its source. **Double-click** opens its diagram in the same tab (**Ctrl/Cmd+double-click**: a new tab). **Back/Forward**: toolbar arrows, **Alt+←/→** (macOS: Ctrl+- / Ctrl+Shift+-) or the mouse's back and forward buttons.
- **Call behaviours** (`views/decomposition.ts`): as with call behaviour actions in SysML v1 tools, a large flow is split into actions typed by action definitions, `action brake : Brake;` or `perform action steer : Steer;`, each definition with its own diagram. The same holds for a state typed by a state definition and a part typed by a part definition.
  - A node whose standard view would show something inside it (subactions, substates, parts; its own or its definition's) carries the **decomposition mark** (a rake, bottom right; CSS `.sysml-decomposition-mark`, a tool extension: hidden in the `omg-spec` theme).
  - **Double-click** opens the definition's diagram when the usage adds nothing of its own, so a behaviour is drawn once and shared by every call; otherwise the usage's diagram, which shows the definition's content with the usage's additions.
  - The node's **context menu**: **Open Definition Diagram**, **Open Element Diagram**, and **Show Usages…** (where a definition is called: pick one to open the diagram it appears in, with it selected).
  - The **breadcrumb** under the toolbar shows the owners of the element in view; click one to open its diagram (Ctrl/Cmd: a new tab).
- **Following the editor**: the element at the cursor is selected in open diagrams (or its nearest owner the diagram shows).
- **Create View…** (editor context menu, the light bulb on a package, part, action or state, or the tree): asks for the kind (the element's standard view first) and a name, inserts `view 'Name' : InterconnectionView { expose X; }` as the last member of the element's package, and opens it.
- **Kind of diagram** (`views/viewSpec.ts` `availableViewKinds`, `automaticView`): an automatic view can be shown as any kind that draws something of the element: a General View of any package, definition or element with members (the element and its members as a tree); an Interconnection, Action Flow or State Transition View of a part, action or state, or of an element owning some (each exposed: a package's parts, a part's actions, a part's states); a Sequence View of an element that owns messages. The kind list in the toolbar (hidden for a declared view; its standard kind marked) or **Show Diagram As…** (the tree, a node's context menu, the command palette) switches; the host keeps the choice per element in the workspace state (`DiagramHost.chooseViewKind`), and the live diagram, the tree and drill-down use it. Choosing the standard kind again forgets it. The view id stays `auto:<kind>:<element>`, so each kind keeps its own layout.
- **Placing nodes by hand**: drag a node to move it; it snaps to a 10 px grid (`sysml.diagrams.snapGrid`, hold **Alt** to place freely). The positions of all nodes of the view are saved in a layout file beside the model, `Camera.sysml` → `Camera.sysml.layout.json` (the file that declares the view, or for an automatic view the element it shows), so they can be committed and the view looks the same for everyone. When the model changes, placed nodes stay where they are; a new element takes its automatic place, or the nearest free place beside its neighbours. A node dragged beyond its parent's edge makes the parent grow; swimlanes stay side by side. Edges whose ends moved are routed again with right angles around the nodes (`layout/orthogonalRouter.ts`), with line jumps where they cross. **Reset Layout** (toolbar, context menu or command palette) forgets the view's positions; **Reset Position** (a node's context menu) forgets one node's.
- **Fine-tuning by hand** (`webview/editor.browser.ts`, `layout/editing.ts`, `layout/layoutEdits.ts`): resize a selected node by its handles (never below its content, `minimumSize`), slide a port along its node's border or drop it on another side, drag labels (edge, port and symbol names), drag the segments of a selected edge, select several nodes (Shift+click, Shift+drag on the background) to align, distribute or size them alike, hide nodes and edges from the view. Every gesture is one `LayoutEdit`; `applyEdit` turns it into the view's new positions, which the panel saves with an undo history (Ctrl+Z, Ctrl+Shift+Z). The layout file (version 2; version 1 is read) keeps, per view, `nodes` (corner relative to the parent, optional size), `ports` (side and offset of the centre), `labels` (offset from an anchor: an edge's route middle or end, a port's or node's corner), `edges` (route points relative to the frame; kept while they still meet their ends, moved along when both ends move alike) and `hidden`.
- **Errors** reported by the language server mark their element in red (`sysml-has-error`).
- **Title block** (Table 25, note to "Nested View"): metadata with values on a view is shown bottom right, `Label: value`, e.g.

  ```sysml
  metadata def ProjectInfo {
      attribute projectName : String; attribute modifiedAt : String;
      attribute author : String; attribute status : StatusKind;
  }
  view overview : GeneralView {
      @ProjectInfo { modifiedAt = "2024-06-05"; status = StatusKind::Draft; projectName = "My Project XYZ"; author = "John Doe"; }
      expose Vehicle::**;
  }
  ```

  `projectName` is labelled Project and `modifiedAt` Date, as in the figure; other features by name.
- **Properties** (SysML side bar, `views/properties.ts`, `host/propertiesView.ts`): the element at the cursor, or the node clicked in a diagram, drawn like its node: the name compartment, general facts (qualified name, owner, multiplicity, direction, value, modifiers, metadata), its typing, specialization, subsetting and redefinition, its feature compartments as on the diagram, and where it is used. Names are links; **Open Diagram** and **Definition Diagram** open its views.
- **Model** (SysML side bar): an inline button on a package or element opens its diagram.

## Pipeline

```
sysml/model ─► model/ ─► views/ ─► layout/ ─► render/scene ─► render/svg ─► CSS
             ModelIndex  DiagramGraph  ELK      Scene (shapes,   SVG with      themes +
             (qualified  (BNF          (ports,  markers, text)   semantic      user sheet
              names)      productions)  nesting)                  classes)
```

| Folder | Role |
|---|---|
| `model/` | `ModelIndex`: elements keyed by qualified name, typing, specialization, subsetting, redefinition, inherited features, connections and flows. |
| `core/` | `graph.ts`: the `DiagramGraph` that view builders produce and layout and rendering read. |
| `views/` | `ViewSpec` (declared `view` usages and the automatic views of Table 34) and the view builders that produce a `DiagramGraph`; `shortNames.ts` shortens names in a built graph. Every node, compartment, port and edge carries its graphical BNF production name. |
| `notation/` | `catalogue.ts` (production → shape, corners, dashing, markers), `labels.ts` (name compartments and compartment rows in textual notation), `text.ts` (formatted text). Notation is decided here and only here; it imports nothing from the other folders except `model/`. |
| `layout/` | Text measurement, ELK layered layout with ports and nesting, orthogonal routing, line jumps (8.2.3.1); positions placed by hand (`positions.ts`, `pinned.ts`) and the router for edges around them (`orthogonalRouter.ts`). `geometry.ts` holds `Box` and `Point`. |
| `render/` | `scene.ts` (graph + layout → scene, using the notation catalogue), then scene → SVG. Geometry, dashing, classes and `data-*` attributes only, no colours or fonts. |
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
| (in `npm run test:unit`) | `diagramEditing.test.ts`: the layout file format, resizing, ports on another side, labels, dragged segments, hiding, and every fixture with its nodes resized and ports moved still well formed. |
| (in `npm run test:unit`) | `diagramPositions.test.ts`: every node of every fixture dragged in turn keeps a well-formed layout (no overlaps, children inside parents, orthogonal edges that start and end on their ends and pass through no other node), new nodes find a free place, parents grow, swimlanes stay packed, line jumps at the real crossings, deterministic output, the layout file format. |
| (in `npm run test:unit`) | `diagramNavigation.test.ts`: call behaviours (`fixtures/navigation`): the decomposition mark, which diagram a double-click opens, usages of a definition, the breadcrumb, which diagram the live diagram shows for the element at the cursor. |
| (in `npm run test:unit`) | `diagramWorkflow.test.ts`: the diagram tree, the element at a cursor, Create View text, Back/Forward, error marking, metadata values. |
| `SYSML_TEST_FILES=diagramWorkflowIntegration.test.js npm test` | In a real VS Code: commands, a panel per view, drill-down with Back/Forward, the Create View code action, the live diagram following the cursor and locking. |
| `npm run test:diagram-themes` | Runs the webview in Chromium/Edge: every theme keeps the notation (the decomposition mark only outside `omg-spec`), the live badge and Lock button, a user stylesheet changes measured sizes, export embeds CSS. |
| `npm run fixtures:update [name]` | Re-captures `src/test/fixtures/notation/*.lsp.json` from the language server (`-- --dir navigation` for `fixtures/navigation`). |
| `npm run notation:sheet -- --release <SysML-v2-Release checkout>` | Writes `out/notation-sheet/index.html`: every fixture rendered next to its specification row and the graphical BNF figures of the productions it uses. |
| `npm run diagrams:gallery` | Writes `out/diagram-gallery/index.html`: every notation fixture and the declared and automatic views of every sample model, drawn in a browser and saved as one self-contained page for review. |
| `npm run preview:diagrams -- <folder>` | Serves the webview page at http://127.0.0.1:47820/ for a folder of SysML files, without VS Code. |

A fixture is a `.sysml` file whose first line names its specification row,
`// spec: Table 9 | Part with Ports | p. 59`, and which declares the view to render.

## General View (Table 25)

`views/generalView.ts` draws a General View in one of two styles:

- **Tree** (default, `render Views::asTreeDiagram`): every shown element is a node; ownership is a composite (◆) or noncomposite (◇) membership edge from the owner, laid out top-down. Specializations, typings, subsettings and redefinitions of one general meet in a single marker. Connections between shown parts are drawn over the finished tree (`layout/overlayRouter.ts`) so they do not reshape it, with their labels placed clear of nodes.
- **Nested** (`render Views::asInterconnectionDiagram`, or an Interconnection View): owned elements are drawn inside their owner's graphical compartment, and connections join the innermost shown parts.

Views declared inside the view (`view view1 { view view1_1 { … } }`) are drawn as framed views with their own content, as in the General View figure of Table 25.

`expose` follows KerML's recursive import rules:

| Written | Shows |
|---|---|
| `expose X;` | X |
| `expose X::*;` | the members of X |
| `expose X::**;` | X and all its members, recursively (a package itself is not drawn) |
| `expose X::*::**;` | all members of X, recursively, but not X |

`filter` expressions are evaluated for metaclass terms (`@SysML::PartUsage`), metadata terms (`@Safety`) and `and`/`or`/`xor`/`not`/parentheses. An expression that cannot be evaluated lets everything pass. Members of an exposed namespace are named relative to it, so `expose context::*` shows `part1`, not `context::part1`.

## Interconnection View (Tables 9, 10, 11)

`views/interconnectionView.ts` draws an Interconnection View as in Table 9 "Part with Graphical Compartment":

- Each exposed part (or part definition) is a node; its parts and items are drawn inside its graphical compartment, recursively to `interconnectionDepth` (default 6). Nodes show their name compartment only: ports and parts are drawn, not listed. Nested parts are named within their owner (`part4 : Part4`).
- Ports straddle the boundary with a glyph for their direction (→ in, ← out, ⇔ inout). A port's direction is its own, else derived from the directed features of its definition, reversed for a conjugated (`~`) type.
- Port sides: a port faces the parts it connects to; otherwise `in` goes left, `out` right, and the rest to the side with fewer ports.
- Port labels (`p1 : PortDef1`, without the direction keyword) are inside the node, below the port, when the node is nested or has a graphical compartment; otherwise outside, beside the port. Ports are shown without `^` even when inherited, as in the figure.
- A port with nested ports is a bar along the boundary with its name written vertically and its nested ports on its outer edge (Table 9 "Part with Ports").
- Connections and bindings join the innermost shown node or port on each end. Their ends are resolved through the connection's owner and the types, specializations, subsettings and redefinitions of each shown part, so connections declared in a definition appear in a usage of it.
- An end below the shown depth becomes a proxy port, a dot labelled `.part4` on the innermost shown part (Table 11 "Proxy Connection").
- Bindings are labelled `=`; connections `«connection» name : Def` in the middle.
- An n-ary connection (three or more ends, Table 11 "Connection (n-ary with 3 ends)") is a dot named with the connection's declaration (`connection1 : ConnectionDef1`) and a solid segment to each shown end, with the end's role name and multiplicity at the end (`a1 ::> a` gives `a1`; BNF `n-ary-segment`). Segments branch from one point on either side of the dot, every other end before it.
- A connection with a definition with direction indication (one whose two ends are named `source…` and `target…`, Table 11 "Connection (with direction indication)", p. 66) is an open arrow labelled with its declaration only.
- An interface usage's `connect` is an `interface-connection` labelled `«interface» name : Def`.

- A flow between the same two ports as a connection is drawn on the connection (8.2.3.16 `flow-on-connection`): a filled arrowhead on the line in the flow's direction, and its payload added to the line's label. Other flows are lines of their own, solid with a filled arrow.

`render Views::asTreeDiagram` on an Interconnection View draws it as a tree General View instead.

### Connection, interface and allocation definitions and usages (Tables 11-13)

- In a General View, a connection, interface or allocation definition whose ends' definitions are all shown is not a node: a binary one is a line between them (`connection-def-graphical`) labelled with its name, each end with its role name above and its multiplicity below (`end [0..1] part end1 : Part1` gives `end1` and `0..1`); one with a `source…` and a `target…` end has an open arrow (Table 11 "Connection Definition (with direction indication)", p. 65). One with three or more ends is a dot named after it with a segment to each end's definition (`n-ary-connection-def`, p. 66).
- Ends of definitions and usages are listed under *ends* (`ends-compartment`): `end1 : Part1`, `end1 ::> part1`.
- Connection, interface and allocation usages listed in a compartment end with what they connect: `interface1 : InterfaceDef1 [1..*] connect pa to pb`, `allocate part1.part1a to part3` (keywords bold). Flows are listed as `flow1 of ItemDef from a to b`, an unnamed one as `a to b`, a succession flow with `succession`, a message with `message`.
- An allocation (`allocate a to b;`) between shown elements is a dashed open arrow labelled «allocate» (`allocate-relationship`, Table 13), drawn whenever both ends are shown. An end through a perform action usage (`allocate part1.action1 to part2.action2` where `action1` is `perform action1;`) is drawn to the action it performs (Table 13 "Allocation (with sub allocation)").
- An action lists the owners of the perform action usages referencing it under *performed by* (Table 15, p. 92), a state the owners of exhibit state usages as `item1 : ItemDef1` under *exhibited by* (Table 17, p. 117), leaving out those drawn as «perform» or «exhibit» edges.

### Use cases (8.2.3.21, 8.2.3.25)

In a General View an actor is a stick figure with its name below, a subject a «subject» node. Subjects, actors and stakeholders hang from their use case by a plain line (`distinguished-parameter-link`) instead of a membership diamond. An `include use case` whose owner and target are both shown is an open arrow labelled «include» from the including use case.

## Action Flow View (Table 15)

`views/actionFlowView.ts` draws each exposed action or action definition with its graphical "action flow" compartment:

- Subactions are nodes (`«action» action2 : Action2`); their parameters are pins on the boundary, `in` and `inout` left, `out` right, labelled without the direction keyword (Table 15 "Action with Parameters"). The exposed action's own parameters sit on its boundary, labelled inside.
- `first start;`, `then done;` and `then terminate;` give the start (filled circle), done (bull's-eye) and terminate (crossed circle) symbols; `fork`/`join` are bars across the flow, `decide`/`merge` hollow diamonds, named beside the symbol when they have a name. A decision's two or three branches leave from separate vertices (the side vertices first, then the far one), and a merge's arrive at separate vertices; the name moves to a free side.
- Successions are dashed with an open arrow, `[guard]` for `if g then x;`, `[else]` for `else x;`. Flows are solid with a filled arrow (dashed for a succession flow); bindings are labelled `=`.
- Successions, flows and bindings declared in the action's definition or generals are drawn too.
- Subactions performed by parts (`perform action0.action1;` in `part1`) are grouped in swimlanes headed `«performer» part0.part1`: dashed bands, edge to edge and equally long. A symbol joins the lane of the node it is connected to. Edges between lanes are routed after layout.
- Send and accept actions (Table 15 "Send Action", "Accept Action", p. 97) have a flag at the top left (a pentagon for send, a notched flag for accept) and, under the name, what they send or accept as written: `new Picture() via displayPort`, `scene : Scene via viewPort`, with `to`, `via`, `when`, `at` and `after` bold. An unnamed one shows only that; an accept action named after its payload (`accept reply : Reply;`) shows `reply : Reply` once. Successions to unnamed ones (`send#1`, `accept#1`) are resolved by order, as for control nodes.
- A flow to an accept action's payload (`trigger1.scene`) or from a send action's `payload` ends at a pin: the payload declaration on the right of an accept action, `payload` on the left of a send action (Table 15 "Accept Action (with succession flow to next action)", "Send Action (with succession flow from other action)", pp. 97-98). A send action that names no payload of its own (`send via displayPort`) shows what flows into its payload first: `shoot.picture via displayPort`. A succession flow is drawn once, as a flow.
- An assignment (`assign x := 1;`) is a rounded «assign» node with `x := 1` under the keyword. A loop is a «loop» node with a `while condition` and `loop body`, a `loop body` and `until condition`, or a `for iterator` (`i : Integer in 1..n`) and `loop body`; an if action is an «if» node with `if condition`, `then body` and, with an `else`, `else body` (Table 15, pp. 93-97). An if action's bodies are the statements as written, one per row, nested blocks indented, keywords bold. A loop's body is by default an action flow inside the loop, its actions and successions under a "loop body" title, with the `until condition` below it (Table 15 "Action with Until Loop (body in graphical notation)", p. 94); with `sysml.diagrams.actionBodies` set to `textual` (or the option `actionBodies: 'textual'`) it is listed as text like an if action's (pp. 93, 95, 96). A compartment below a node's graphical compartment is a `footer` of the graph node. Unnamed if and loop actions are numbered `action#N` in successions, as the language server names them.
- An action's own attributes (not its parameters) are listed in an "attributes" compartment above its action flow, which is then titled "action flow" (Table 15 "Action with Until Loop").
- A parameter whose value names a pin or a port (`in item scene = trigger.scene;`, `in :>> receiver = viewPort;`) is joined to it by a binding labelled `=`, and its pin shows its name without the value. A port of an exposed part is drawn on that part, beside the action: before it when the part is exposed before the action, after it otherwise (Table 15 "Accept and Send Action Flow", p. 99, where the action is drawn as the exposed perform action around its subactions). Pins of a send or accept action show their own names only (`picture`, not `picture :>> payload`).

## State Transition View (Table 17)

`views/stateTransitionView.ts` draws each exposed state or state definition with its graphical "state transition" compartment, substates nested to `stateDepth` (default 4):

- A state lists `entry`, `do` and `exit` in a "state actions" compartment, keywords bold; a send or accept action reads `entry send Ping() to peer`, `do accept pong : Pong`.
- `entry; then s;` is a transition from a start symbol; a transition to `done` ends at a done symbol. `state a; then state b;` (a succession between states) is drawn as a transition.
- Transitions are solid with an open arrow, labelled `trigger[guard] / effect`.
- A `parallel` state shows «parallel» under its name and its substates side by side as regions, with no transitions between them.

## Sequence View (8.2.3.9, 8.2.3.16)

`views/sequenceView.ts` and `layout/sequenceLayout.ts` draw a Sequence View of an occurrence or part that owns messages:

- Each part (or occurrence, item, actor) of the context, and each message end, is a lifeline: a head node `name : Type` and a dashed line below it. Lifelines are not moved by hand.
- Each message end is an event, a dot on its lifeline (`sq-proxy`). A message is a solid line with an open arrow from event to event, labelled `name of Payload`; a message to the same lifeline loops to the right.
- Messages are in the order they are written, except where a succession between events (`first a.e1 then b.e2;`) puts one before another. A succession between events is a dashed open arrow; on one lifeline it is a bracket beside the events.

## Language server

The extension uses the fork [anwestm/sysml-v2-lsp](https://github.com/anwestm/sysml-v2-lsp)
(branch `main`), vendored as `vendor/sysml-v2-lsp-<version>.tgz`.
After changing the fork (checked out next to this repository), rebuild and
vendor it with `npm run lsp:vendor`, then `npm run fixtures:update`.

The fork adds to `sysml/model` what the diagrams need:

- SysML binding connectors (`bind a = b;`): `binding` relationships with `ownerId`, the element whose body declares them.
- Connector ends with their names (roles) and multiplicities (`ends` on connections, also n-ary ones; `sourceMultiplicity`/`targetMultiplicity` on `connection` relationships).
- Metadata usages in a body with their values (`metadata` on elements: `@ProjectInfo { author = "…"; }`).
- Alias targets (`aliasTarget`).
- Interface definitions' ends (port usages) and interface usages' `connect` (a `connection` relationship); a connection end's multiplicity written after `end` (`end [0..1] part e`).
- Comments (kind `comment`) with `body`, `about` and `locale`, no longer read as their owner's documentation; textual representations with `language` and `body`; dependencies (kind `dependency`) with `clients` and `suppliers`, and a binary one as a `dependency` relationship; imports as `import` relationships with `importKind` and `visibility`. The diagrams do not draw these yet.
- Send and accept action usages (kinds `send action`, `accept action`) with `actionExpression`, what they send or accept as written, and `stateAction` for a state's `entry send …` / `do accept …`.
- Assign, if and loop action usages (kinds `assign action`, `if action`, `while loop action`, `for loop action`): an assignment's `actionExpression` (`x := 1`); `ifCondition`, `whileCondition`, `untilCondition`, `forIterator`, and `body` and `elseBody` with one statement per line.
- State actions (`stateActions` on states, `stateAction` on their perform action usages) and transitions' `trigger`, `guard` and `effect`; transitions written after a state (`state s; accept T then t;`) and entry transitions (`entryTransition`).
- Successions in action bodies (`first a then b;`, `then x;` after a node, `if g then x;`, `else x;`, `succession first a if g then b;`) and state bodies (`state a; then state b;`): `succession` relationships with `ownerId`, `guard` and `isElse`. Unnamed nodes are numbered by keyword (`decide#1`, `terminate#1`).
- Parallel states (`isParallel`).
- Filter expressions with their spaces.

Still worked around in `model/modelIndex.ts`:

- `resolvedTypes.features` omits inherited features: computed from the specialization graph.
- `partType` is overloaded with subsetting and specialization targets: typing comes from `typing` relationships.
- `declaredName` is null for features named by reference (`perform action2;`): shown as the reference.
- `variant` is not flagged: inferred from a variation owner.
- Connection ends written with `::` (`connect camera::optics to camera::imaging`) are feature chains: resolved like `camera.optics`.
- Variants named by reference (`variant part1;`) arrive as `ref` children with no name and no reference subsetting: shown by the referenced name in the `variants` compartment.

Standard views not drawn yet: GridView, BrowserView and GeometryView are drawn as a General View (a BrowserView as a tree) with a note in the frame.
