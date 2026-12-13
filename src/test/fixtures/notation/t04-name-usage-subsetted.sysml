// spec: Table 4 | Name Compartment - Subsetted Usage | p. 35
package Fixture {
    part def PartDef1S;
    part part1;
    part part1S : PartDef1S [2] subsets part1;
    view fig : StandardViewDefinitions::GeneralView {
        expose part1S;
    }
}
