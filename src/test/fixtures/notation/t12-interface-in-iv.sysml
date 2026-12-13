// spec: Table 12 | Interface in Interconnection View | p. 75
package Fixture {
    port def P4;
    port def P2;
    part def Part1;
    part def Part2;
    interface def InterfaceDef1 {
        end e1 : P4;
        end e2 : P2;
    }
    part context {
        part part1 : Part1 {
            port p4 : P4;
        }
        part part2 : Part2 {
            port p2 : P2;
        }
        interface interface1 : InterfaceDef1 connect part1.p4 to part2.p2;
    }
    view fig : StandardViewDefinitions::InterconnectionView {
        expose context;
    }
}
