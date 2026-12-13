// spec: Table 4 | Feature Membership (isComposite=true), owned by a usage | p. 38
package Fixture {
    part def Part1;
    part def Part2;
    part part1 : Part1 [0..1] {
        part part2 : Part2 [0..*];
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
        expose part1::part2;
    }
}
