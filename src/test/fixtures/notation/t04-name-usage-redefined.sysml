// spec: Table 4 | Name Compartment - Redefined Usage (with binding) | p. 35
package Fixture {
    part def PartDef1R;
    part def Context {
        part part1;
        part part2;
    }
    part def SpecializedContext :> Context {
        part part1R : PartDef1R [1] redefines part1 = part2;
        view fig : StandardViewDefinitions::GeneralView {
            expose part1R;
        }
    }
}
