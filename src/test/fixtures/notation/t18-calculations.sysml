// spec: Table 18 | Calculation Definition | p. ?
// spec: Table 18 | Calculation | p. ?
// spec: Table 18 | Calcs Compartment | p. ?
package Fixture {
    calc def CalcDef1;
    calc calc1 : CalcDef1;
    part def Container {
        calc calc2 : CalcDef1;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose CalcDef1;
        expose calc1;
        expose Container;
    }
}
