// spec: Table 4 | Variants Compartment | p. 39
package Fixture {
    item def ItemDef;
    part def Part1 :> ItemDef;
    item def Item1 :> ItemDef;
    part part1 : Part1;
    item item1 : Item1;
    variation item itemChoice : ItemDef {
        variant part1;
        variant item1;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose itemChoice;
    }
}
