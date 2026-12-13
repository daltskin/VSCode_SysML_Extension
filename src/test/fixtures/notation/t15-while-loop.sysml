// spec: Table 15 | Action with While Loop (body in textual notation) | p. 95
// view-options: {"actionBodies":"textual"}
package Fixture {
    action actionWithLoop2 {
        in attribute x : Integer;
        out attribute y : Integer;
        attribute increment : Integer = 1;
        first start;
        then assign y := 0;
        then action loop2 while x < 10 {
            assign y := 2*x;
            then assign x := x + increment;
        }
        then done;
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose actionWithLoop2;
    }
}
