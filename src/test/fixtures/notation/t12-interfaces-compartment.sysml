// spec: Table 12 | Interfaces Compartment | p. 75
package Fixture {
    interface def InterfaceDef1;
    interface def InterfaceDef2;
    part part1 {
        port pa;
        port pb;
        interface interface1 : InterfaceDef1 [1..*] connect pa to pb;
        interface interface2 : InterfaceDef2 connect pb to pa;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
    }
}
