// spec: Table 13 | Allocation (with sub allocation) | p. 79
package Fixture {
    part def Part1;
    part def Part2;
    action action1;
    action action2;
    part part1 : Part1 {
        perform action1;
    }
    part part2 : Part2 {
        perform action2;
    }
    allocate part1 to part2 {
        allocate part1.action1 to part2.action2;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
        expose part2;
        expose action1;
        expose action2;
    }
}
