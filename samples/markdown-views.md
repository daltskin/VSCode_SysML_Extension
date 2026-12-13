# Markdown Examples

This *is* **Markdown** with SysML v2 diagrams. A `sysmlv2-view` fence names a
model file and, optionally, what to show:

- a **view usage** declared in the model (`view: 'General Overview'`, or
  `Package::view` when the name is ambiguous);
- an **element**, shown in its standard view (`view: ClimateControl`);
- a **standard view kind**: `GeneralView` (the whole file, also the default),
  `InterconnectionView`, `ActionFlowView` or `StateTransitionView`.

Diagrams are drawn with the same renderer as the diagram editor, in the
document theme. **SysML: Export Markdown Diagrams to SVG** writes them as SVG
files and replaces the fences with image links.

## General View of a file

```sysmlv2-view
model: vehicle-model.sysml
```

## A view declared in the model

```sysmlv2-view
model: view-showcase.sysml
view: General Overview
```

## An element in its standard view

```sysmlv2-view
model: smart-home.sysml
view: ClimateControl
```

## Interconnection View

```sysmlv2-view
model: Camera Example/camera-ibd.sysml
view: InterconnectionView
```

## Action Flow View

```sysmlv2-view
model: Camera Example/camera-activity.sysml
view: ActionFlowView
```

## State Transition View

```sysmlv2-view
model: Camera Example/camera-states.sysml
view: StateTransitionView
```
