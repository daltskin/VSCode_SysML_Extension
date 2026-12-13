// spec: Table 4 | Subclassification | p. 36
package Fixture {
    attribute def Attribute1;
    attribute def Attribute2;
    action def Action1;
    item def Item1;
    part def Part2 {
        attribute attribute1 : Attribute1;
        perform action action1 : Action1;
    }
    part def Part2S :> Part2 {
        attribute attribute2 : Attribute2;
        item item1 : Item1 [0..*];
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose Part2;
        expose Part2S;
    }
}
