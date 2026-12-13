// spec: Table 24 | View Definition | p. ?
// spec: Table 24 | View | p. ?
// spec: Table 24 | Viewpoint Definition | p. ?
// spec: Table 24 | Viewpoint | p. ?
// spec: Table 24 | Views Compartment | p. ?
package Fixture {
    // The figure's view comes first: a fixture is drawn with the first view it declares.
    view fig : StandardViewDefinitions::GeneralView {
        expose ViewDef1;
        expose ViewpointDef1;
        expose viewpoint1;
        expose Container;
    }
    view def ViewDef1;
    viewpoint def ViewpointDef1;
    viewpoint viewpoint1 : ViewpointDef1;
    part def Container {
        view view2 : ViewDef1;
    }
}
