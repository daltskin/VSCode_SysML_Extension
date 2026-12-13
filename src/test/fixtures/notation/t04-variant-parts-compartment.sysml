// spec: Table 4 | Variant Parts Compartment | p. 39
package Fixture {
    part def PartDef;
    part def PartDef1 :> PartDef;
    part def PartDef2 :> PartDef;
    variation part partChoice : PartDef {
        variant part part1 : PartDef1;
        variant part part2 : PartDef2;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose partChoice;
    }
}
