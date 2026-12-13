// spec: Table 14 | Flows Compartment | p. 82
package Fixture {
    item def ItemDef;
    part context {
        part part1 { port port1; event occurrence e1; }
        part part2 { port port2; event occurrence e2; }
        action action1 { out output; }
        action action2 { in input; }
        flow flow1 of ItemDef from part1.port1 to part2.port2;
        flow flow2 from action1.output to action2.input;
        flow action1.output to action2.input;
        succession flow action1.output to action2.input;
        message msg from part1.e1 to part2.e2;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose context;
    }
}
