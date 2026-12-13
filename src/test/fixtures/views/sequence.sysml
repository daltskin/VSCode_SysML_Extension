// Sequence View (8.2.3.9 sequence-view): lifelines, events, messages, successions.
package Seq {
    item def Request;
    item def Response;
    part def Client;
    part def Server;
    part def Logger;
    occurrence def Handshake {
        part client : Client {
            event occurrence sendRequest;
            event occurrence receiveResponse;
        }
        part server : Server {
            event occurrence receiveRequest;
            event occurrence sendResponse;
        }
        part logger : Logger;
        message response of Response from server.sendResponse to client.receiveResponse;
        message request of Request from client.sendRequest to server.receiveRequest;
        message audit from server to logger;
        message retry from client to client;
        first client.sendRequest then client.receiveResponse;
        first server.receiveRequest then server.sendResponse;
    }
    view handshake : StandardViewDefinitions::SequenceView {
        expose Handshake;
    }
}
