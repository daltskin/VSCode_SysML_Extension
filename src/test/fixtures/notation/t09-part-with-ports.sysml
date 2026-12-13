// spec: Table 9 | Part with Ports | p. 59
package Fixture {
    port def PortDef0;
    port def PortDef1;
    port def PortDef2;
    port def PortDef3;
    port def PortDef4;
    port def PortDef5;
    part part1 {
        port p0 : PortDef0 {
            port p1 : PortDef1;
            port p2 : PortDef2;
            port p3 : PortDef3;
        }
        port p4 : PortDef4;
        port p5 : PortDef5;
    }
    view fig : StandardViewDefinitions::InterconnectionView {
        expose part1;
    }
}
