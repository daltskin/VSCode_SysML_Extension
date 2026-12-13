// spec: Table 10 | Ports Compartment | p. 62
package Fixture {
    port def PortDef1;
    port def PortDef2;
    port def PortDef3;
    port def PortDef3R;
    port def PortDef9;
    port def PortDef11;
    part def Base {
        port port2 : PortDef2;
        port port3 : PortDef3;
    }
    part def Container :> Base {
        port port1 : PortDef1 [1..*] ordered nonunique;
        port port3R : PortDef3R redefines port3;
        ref port port9 : PortDef9;
        port port10;
        port port11 : ~PortDef11;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose Container;
    }
}
