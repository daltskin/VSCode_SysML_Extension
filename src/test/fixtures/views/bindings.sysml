// Bindings to attributes and views without expose (Interconnection View, 8.2.3.11-13).
package Craft {
    port def DataPort;

    part def Payload {
        port dataOut : DataPort;
        attribute mass;
    }

    part def Bus {
        port dataIn : DataPort;
        part computer {
            part core;
            part cache;
            connect core to cache;
        }
    }

    part def Spacecraft {
        attribute payloadMassBudget;

        part payload : Payload;
        part bus : Bus;

        connection dataFlow connect payload.dataOut to bus.dataIn;

        // One end on an attribute of the part itself, the other below the shown depth.
        bind payload.mass = payloadMassBudget;

        // Exposes nothing: shows what it is declared in.
        view craftIv : StandardViewDefinitions::InterconnectionView;
        view busIv : StandardViewDefinitions::InterconnectionView { expose Craft::Bus; }
    }
}
