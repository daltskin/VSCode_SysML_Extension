// spec: Table 15 | Actions with and without Conditional Succession | p. 91
package Fixture {
    action def Action1;
    action def Action2;
    action context {
        attribute guard1 : ScalarValues::Boolean;
        // The table's first form (`succession action1 if guard1 then action2;`) has
        // no `first`, which the grammar requires (8.2.2.13.4 GuardedSuccession);
        // its second form, the shorthand after the source, is used here.
        action action1 : Action1;
        if guard1 then action2;
        action action2 : Action2;
        action action3 : Action1;
        then action action4 : Action2;
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose context;
    }
}
