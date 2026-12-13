// spec: Table 17 | State with entry, do and exit actions (entry send, do accept: 8.2.2.18.2) | p. 115
package Fixture {
    item def Ping;
    item def Pong;
    part def Peer;
    state def Link {
        part peer : Peer;
        state waiting {
            entry send Ping() to peer;
            do accept pong : Pong;
            exit action1;
        }
        action action1;
    }
    view fig : StandardViewDefinitions::StateTransitionView {
        expose Link;
    }
}
