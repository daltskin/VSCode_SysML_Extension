// spec: Table 17 | State with Graphical Compartment with standard state transition view (sequential states) | p. 115
// spec: Table 17 | Transition | p. 116
package Fixture {
    item def Trigger1;
    action action1;
    state compositeState1 {
        attribute guard1 : ScalarValues::Boolean;
        entry; then state1;
        state state1;
        transition
            first state1
            accept Trigger1
            if guard1
            do action1
            then state2;
        state state2;
        then done;
    }
    view fig : StandardViewDefinitions::StateTransitionView {
        expose compositeState1;
    }
}
