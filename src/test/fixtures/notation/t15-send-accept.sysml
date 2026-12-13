// spec: Table 15 | Accept Action | p. 97
// spec: Table 15 | Send Action | p. 97
package Fixture {
    item def Request;
    item def Reply;
    part def Server;
    action context {
        in item req : Request;
        part server : Server;
        attribute limit;
        first start;
        then send req to server;
        then accept reply : Reply;
        then action notify send reply via server;
        then accept when limit > 10;
        then done;
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose context;
    }
}
