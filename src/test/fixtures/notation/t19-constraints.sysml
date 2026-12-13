// spec: Table 19 | Constraint Definition | p. ?
// spec: Table 19 | Constraint | p. ?
// spec: Table 19 | Constraints Compartment | p. ?
package Fixture {
    constraint def ConstraintDef1;
    constraint constraint1 : ConstraintDef1;
    part def Container {
        constraint constraint2 : ConstraintDef1;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose ConstraintDef1;
        expose constraint1;
        expose Container;
    }
}
