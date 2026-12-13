// spec: Table 17 | State with Graphical Compartment with standard state transition view (parallel states) | p. 115
package Fixture {
    state compositeState2 parallel {
        state state1 {
            entry; then 'state1.1';
            state 'state1.1';
        }
        state state2 {
            entry; then 'state2.1';
            state 'state2.1';
        }
    }
    view fig : StandardViewDefinitions::StateTransitionView {
        expose compositeState2;
    }
}
