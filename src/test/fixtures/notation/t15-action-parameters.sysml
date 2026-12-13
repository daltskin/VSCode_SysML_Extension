// spec: Table 15 | Action with Parameters | p. 88
package Fixture {
    item def ItemDef1 {
        in item item1_1;
        out item item1_2;
        in item item1_3;
    }
    item def ItemDef2;
    action context {
        action action1 {
            inout param1 : ItemDef1;
            out param2 : ItemDef2;
        }
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose context;
    }
}
