// spec: Table 15 | If-Then Structured Control Action | p. 96
// spec: Table 15 | If-Then-Else Structured Control Action | p. 97
package Fixture {
    action ifs {
        in attribute a : Integer;
        out attribute b : Integer;
        action ifThenAction if a < 0 {
            assign a := -a;
        }
        action ifThenElseAction if a >= 20 {
            assign b := 100;
        } else {
            assign b := 0;
        }
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose ifs;
    }
}
