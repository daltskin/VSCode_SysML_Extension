// spec: Table 4 | Redefinition | p. 37
package Fixture {
    part def Part1;
    part def Part1S;
    part def Part2;
    part def Part2R;
    part part1 : Part1 [0..*] {
        part part2 : Part2 [0..*];
    }
    part part1S : Part1S [1] :> part1 {
        part part2R : Part2R :>> part2;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
        expose part1::part2;
        expose part1S;
        expose part1S::part2R;
    }
}
