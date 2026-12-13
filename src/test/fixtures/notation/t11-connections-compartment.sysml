// spec: Table 11 | Connections Compartment | p. 67
package Fixture {
    connection def ConnectionDef1;
    connection def ConnectionDef2;
    part part1 {
        part a;
        part b;
        connection connection1 : ConnectionDef1 [1..*] connect a to b;
        connection connection2 : ConnectionDef2 connect b to a;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose part1;
    }
}
