// spec: Table 15 | Action with For Loop | p. 96
// view-options: {"actionBodies":"textual"}
package Fixture {
    action actionWithLoop3 {
        in attribute n : Integer;
        out attribute y : Integer;
        first start;
        then assign y := 0;
        then action forLoop1 for i : Integer in 1..n {
            assign y := y + i;
        }
        then done;
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose actionWithLoop3;
    }
}
