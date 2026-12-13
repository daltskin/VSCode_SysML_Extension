// spec: Table 9 | Part performs an action that it owns as well as a reference-subsetted action declared elsewhere | p. 59
package Fixture {
    part part0 {
        perform action action1;
        perform action2;
    }
    action action2;
    view fig : StandardViewDefinitions::GeneralView {
        expose part0;
        expose part0::action1;
        expose action2;
    }
}
