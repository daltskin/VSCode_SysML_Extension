// spec: Table 15 | Accept Action (with succession flow to next action) | p. 97
package Fixture {
    port viewPort;
    item def Scene;
    action context {
        action trigger1 accept scene : Scene via viewPort;
        succession flow from trigger1.scene to action2.scene;
        action action2 {
            in item scene : Scene;
        }
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose context;
    }
}
