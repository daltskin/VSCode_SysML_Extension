// spec: Table 4 | Part defined by Part Definition | p. 36
package Fixture {
    attribute def Attribute1;
    attribute def Attribute2;
    action def Action1;
    part def Part2;
    part def Part1 {
        attribute attribute1 : Attribute1;
        perform action action1 : Action1;
    }
    part part1 : Part1 {
        attribute attribute2 : Attribute2;
        part part2 : Part2 [0..*];
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose Part1;
        expose part1;
    }
}
