// spec: Table 4 | Feature Membership (isComposite=true), owned by a definition | p. 38
package Fixture {
    part def Part2;
    part def PartDef1 {
        part part2 : Part2 [0..*];
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose PartDef1;
        expose PartDef1::part2;
    }
}
