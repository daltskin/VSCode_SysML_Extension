// spec: Table 15 | Actions with Control Nodes | p. 92
package Fixture {
    action context {
        attribute guard1 : ScalarValues::Boolean;
        attribute guard2 : ScalarValues::Boolean;
        first start;
        then fork fork1;
            then action1;
            then action2;
        action action1;
        then join1;
        action action2;
        then join1;
        join join1;
        then decide decision1;
            if guard2 then action3;
            if guard1 then action4;
        action action3;
        then merge1;
        action action4;
        then merge1;
        merge merge1;
        then terminate;
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose context;
    }
}
