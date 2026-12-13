// spec: Table 11 | Connection | p. 66
package Fixture {
    part def Part1;
    part def Part2;
    connection def ConnectionDef1 {
        end part end1 : Part1;
        end part end2 : Part2;
    }
    part context {
        part part1 : Part1;
        part part2 : Part2;
        connection connection1 : ConnectionDef1 connect part1 to part2;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose context::*;
    }
}
