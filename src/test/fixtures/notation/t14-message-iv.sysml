// spec: Table 14 | Message (in Interconnection View) | p. 82
package Fixture {
    item def Item1;
    part def Part1;
    part def Part2;
    part context {
        part part1 : Part1 {
            event occurrence ev1;
        }
        part part2 : Part2 {
            event occurrence ev2;
        }
        message of item1 : Item1 from part1.ev1 to part2.ev2;
    }
    view fig : StandardViewDefinitions::InterconnectionView {
        expose context;
    }
}
