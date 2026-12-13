// spec: Table 4 | Name Compartment - Usage (variation) | p. 35
// spec: Table 4 | Name Compartment - Usage (variant) | p. 35
package Fixture {
    part def PartDef1;
    variation part part1 : PartDef1 {
        variant part part1a : PartDef1;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
        expose part1::part1a;
    }
}
