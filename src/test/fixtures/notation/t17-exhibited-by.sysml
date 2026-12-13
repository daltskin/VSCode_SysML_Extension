// spec: Table 17 | Exhibited By Compartment | p. 117
package Fixture {
    item def ItemDef1;
    state operating;
    item item1 : ItemDef1 {
        exhibit operating;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose operating;
    }
}
