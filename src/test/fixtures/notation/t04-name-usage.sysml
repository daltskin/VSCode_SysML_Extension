// spec: Table 4 | Name Compartment - Usage (without and with short name) | p. 35
package Fixture {
    part def PartDef1;
    part def PartDef2;
    part part1 : PartDef1;
    part <'p#2'> part2 : PartDef2;
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
        expose part2;
    }
}
