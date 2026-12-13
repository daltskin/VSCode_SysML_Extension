// spec: Table 11 | Connection Definition | p. 65
// spec: Table 11 | Connection | p. 66
package Fixture {
    part def Part1;
    part def Part2;
    connection def ConnectionDef1 {
        end end1 : Part1;
        end end2 : Part2;
    }
    part part1 : Part1;
    part part2 : Part2;
    connection connection1 : ConnectionDef1 {
        end end1 ::> part1;
        end end2 ::> part2;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose ConnectionDef1;
        expose connection1;
    }
}
