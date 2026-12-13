// spec: Table 9 | Part | p. 59
package Fixture {
    part def PartDef1;
    part part1 : PartDef1;
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
    }
}
