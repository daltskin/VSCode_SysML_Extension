// spec: Table 10 | Directed Features Compartment | p. 62
package Fixture {
    attribute def AttributeDef1;
    attribute def AttributeDef2;
    attribute def AttributeDef3;
    item def ItemDef1;
    item def ItemDef2;
    item def ItemDef3;
    port def PortDef1 {
        in attribute attribute1 : AttributeDef1;
        out attribute attribute2 : AttributeDef2;
        inout attribute attribute3 : AttributeDef3;
        in item item1 : ItemDef1;
        out item item2 : ItemDef2;
        inout item item3 : ItemDef3;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose PortDef1;
    }
}
