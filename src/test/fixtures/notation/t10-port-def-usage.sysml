// spec: Table 10 | Port Definition | p. 62
// spec: Table 10 | Port | p. 62
package Fixture {
    port def PortDef1 {
        attribute a1;
    }
    port port1 : PortDef1;
    view fig : StandardViewDefinitions::GeneralView {
        expose PortDef1;
        expose port1;
    }
}
