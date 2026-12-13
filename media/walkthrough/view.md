# Views are part of the model

**Create View…** asks for a name, a standard view and the elements to expose, and writes it into the model:

```sysml
view 'Power Overview' : InterconnectionView {
    expose CameraSystem::power;
    expose CameraSystem::imaging;
}
```

The view then appears in the **Diagrams** view and is versioned with the model. Change the `expose`
members, or add a `filter`, and the diagram follows.

The standard views are `GeneralView`, `InterconnectionView`, `ActionFlowView` and `StateTransitionView`.
