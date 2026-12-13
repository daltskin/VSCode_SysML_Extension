// spec: Table 8 | Item Definition | p. ?
// spec: Table 8 | Item | p. ?
// spec: Table 8 | Item (reference) | p. ?
// spec: Table 8 | Items Compartment | p. ?
package Fixture {
    item def ItemDef1;
    item item1 : ItemDef1;
    ref item item2 : ItemDef1;
    part def Container {
        item item3 : ItemDef1;
        ref item item4 : ItemDef1 [*];
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose ItemDef1;
        expose item1;
        expose item2;
        expose Container;
    }
}
