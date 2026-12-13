// spec: Table 15 | Accept Action | p. 97
package Fixture {
    port viewPort;
    item def Scene;
    action context {
        action trigger1 accept scene : Scene via viewPort;
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose context;
    }
}
