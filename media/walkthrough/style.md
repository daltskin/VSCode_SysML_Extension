# Your own look with CSS

The renderer decides **what** is drawn: shapes, corners, markers, dashing and text, as the SysML v2
specification prescribes. CSS decides **how** it looks.

- `sysml.diagrams.theme`: `document` (light, for documents), `omg-spec` (black and white, as in the
  specification) or `dark`.
- `sysml.diagrams.stylesheet`: a CSS file applied on top, for example `.sysml/diagrams.css`.

```css
.sysml-diagram {
    --sysml-font-family: "Arial", sans-serif;
    --sysml-header-structure: #dbe7f3;
    --sysml-frame-line: #00305e;
}
/* Highlight parts annotated with #Safety */
.sysml-diagram .sysml-meta-Safety > .sysml-node-shape { stroke: #c00000; stroke-width: 2px; }
```

Text is measured with the fonts the CSS gives, so a larger font gives larger nodes. Exported SVGs embed
the stylesheet.
