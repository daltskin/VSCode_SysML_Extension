// spec: Table 11 | Connection | p. 66
// End multiplicities of a binary connection usage, at its ends (connector-end multiplicity, 8.2.3.13).
package Fixture {
    part def Part1;
    part def Part2;
    part context {
        part part1 : Part1;
        part part2 : Part2;
        connection connection1 connect [1] part1 to [0..*] part2;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose context::*;
    }
}
