// spec: Table 17 | States Compartment | p. 117
// spec: Table 17 | Exhibit States Compartment | p. 117
package Fixture {
    state def StateDef1;
    state def StateDef2;
    state state10;
    part def Part0 {
        state state1 : StateDef1 [1..*] ordered nonunique;
        exhibit state10;
        state state11 {
            state 'state11.1';
        }
        exhibit state state2 : StateDef2;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose Part0;
    }
}
