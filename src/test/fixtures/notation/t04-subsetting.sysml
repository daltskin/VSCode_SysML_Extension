// spec: Table 4 | Subsetting | p. 37
package Fixture {
    attribute def Attribute2;
    attribute def Attribute3;
    part def Part1;
    part def Part2;
    part def Part3;
    part part1 : Part1 {
        attribute attribute2 : Attribute2;
        part part2 : Part2 [0..*];
    }
    part part1S :> part1 {
        attribute attribute3 : Attribute3;
        part part3 : Part3 [0..*];
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
        expose part1S;
    }
}
