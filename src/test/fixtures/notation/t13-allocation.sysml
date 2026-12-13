// spec: Table 13 | Allocation | p. 79
package Fixture {
    part def Part1;
    part def Part2;
    part part1 : Part1;
    part part2 : Part2;
    allocate part1 to part2;
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
        expose part2;
    }
}
