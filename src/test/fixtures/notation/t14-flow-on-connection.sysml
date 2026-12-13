// spec: Table 14 | Flow (drawn on a connection: 8.2.3.16 flow-on-connection) | p. 81
package Fixture {
    item def Fuel;
    item def Heat;
    port def FuelPort { out item fuel : Fuel; }
    part def Tank { port supply : FuelPort; }
    part def Engine { port intake : ~FuelPort; }
    part context {
        part tank : Tank;
        part engine : Engine;
        connect tank.supply to engine.intake;
        flow of Fuel from tank.supply to engine.intake;
        flow of Heat from engine.intake to tank.supply;
    }
    view fig : StandardViewDefinitions::InterconnectionView {
        expose context;
    }
}
