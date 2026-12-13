// spec: Table 17 | Exhibit (shorthand notation) | p. 116
// spec: Table 17 | Exhibit State | p. 116
package Fixture {
    state def State1;
    state state1 : State1;
    part def Part1;
    part part1 {
        exhibit state1;
    }
    part part2 : Part1 {
        exhibit state state2 : State1;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
        expose state1;
        expose part2;
        expose part2::state2;
    }
}
