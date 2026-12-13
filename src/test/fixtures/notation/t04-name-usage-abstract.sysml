// spec: Table 4 | Name Compartment - Usage (abstract) | p. 35
package Fixture {
    part def PartDef1;
    abstract part part1 : PartDef1;
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
    }
}
