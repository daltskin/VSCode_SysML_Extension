// spec: Table 5 | Attribute Definition | p. ?
// spec: Table 5 | Attribute | p. ?
// spec: Table 5 | Attributes Compartment | p. ?
package Fixture {
    attribute def AttributeDef1;
    attribute attribute1 : AttributeDef1;
    part def Container {
        attribute attribute2 : AttributeDef1;
        attribute attribute3 : AttributeDef1 [0..1];
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose AttributeDef1;
        expose attribute1;
        expose Container;
    }
}
