// spec: Table 14 | Flow | p. 81
package Fixture {
    item def Item1;
    action def Action1;
    action def Action2;
    action context {
        action action1 : Action1 {
            out item1 : Item1;
        }
        action action2 : Action2 {
            in item1 : Item1;
        }
        flow action1.item1 to action2.item1;
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose context;
    }
}
