// spec: Table 20 | Requirement Definition | p. ?
// spec: Table 20 | Requirement | p. ?
// spec: Table 20 | Requirements Compartment | p. ?
package Fixture {
    requirement def RequirementDef1;
    requirement requirement1 : RequirementDef1;
    part def Container {
        requirement requirement2 : RequirementDef1;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose RequirementDef1;
        expose requirement1;
        expose Container;
    }
}
