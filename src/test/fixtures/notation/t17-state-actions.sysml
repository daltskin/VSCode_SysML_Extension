// spec: Table 17 | State with entry, do and exit actions | p. 115
package Fixture {
    state def StateDef1;
    action action1;
    action action2;
    action action3;
    state context {
        state state1 : StateDef1 {
            entry action1;
            do action2;
            exit action3;
        }
    }
    view fig : StandardViewDefinitions::StateTransitionView {
        expose context;
    }
}
