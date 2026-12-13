// spec: Table 4 | Variant Membership | p. 38
package Fixture {
    part def Part1;
    part def Part1a;
    part def Part1b;
    variation part part1 : Part1 {
        variant part part1a : Part1a;
        variant part part1b : Part1b;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
        expose part1::part1a;
        expose part1::part1b;
    }
}
