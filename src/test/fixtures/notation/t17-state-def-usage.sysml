// spec: Table 17 | State Definition | p. 114
// spec: Table 17 | State | p. 115
package Fixture {
    state def StateDef1 {
        state s1;
    }
    state state1 : StateDef1;
    view fig : StandardViewDefinitions::GeneralView {
        expose StateDef1;
        expose state1;
    }
}
