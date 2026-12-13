// spec: Table 15 | Send Action | p. 97
package Fixture {
    item def Picture;
    port displayPort;
    action context {
        action send1 send new Picture() via displayPort;
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose context;
    }
}
