// spec: Table 11 | Connection (with direction indication) | p. 66
package Fixture {
    part def Part1;
    part def Part2;
    connection def ConnectionDef2 {
        end [1..1] part sourceEnd : Part1;
        end [1..*] part targetEnd : Part2;
    }
    part context {
        part part1 : Part1;
        part part2 : Part2;
        connection connection2 : ConnectionDef2 connect part1 to part2;
    }
    view fig : StandardViewDefinitions::InterconnectionView {
        expose context;
    }
}
