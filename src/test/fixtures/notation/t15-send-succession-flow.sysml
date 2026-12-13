// spec: Table 15 | Send Action (with succession flow from other action) | p. 98
package Fixture {
    item def Picture;
    port displayPort;
    action context {
        action shoot {
            out item picture : Picture;
        }
        action send1 send via displayPort;
        succession flow from shoot.picture to send1.payload;
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose context;
    }
}
