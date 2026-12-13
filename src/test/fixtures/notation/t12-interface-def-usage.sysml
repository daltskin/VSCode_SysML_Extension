// spec: Table 12 | Interface Definition | p. 75
// spec: Table 12 | Interface Usage | p. 75
package Fixture {
    port def Port1;
    port def Port2;
    interface def InterfaceDef1 {
        end port1 : Port1;
        end port2 : Port2;
    }
    port pa : Port1;
    port pb : Port2;
    interface interface1 : InterfaceDef1 {
        end port1 :> pa;
        end port2 :> pb;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose InterfaceDef1;
        expose interface1;
    }
}
