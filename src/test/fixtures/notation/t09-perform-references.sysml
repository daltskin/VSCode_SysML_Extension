// spec: Table 9 | Part performs an action that explicitly reference-subsets another, differently-named action | p. 60
package Fixture {
    action def Action3;
    action action3 : Action3;
    part part0 {
        perform action action1 references action3;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose part0;
        expose part0::action1;
        expose action3;
    }
}
