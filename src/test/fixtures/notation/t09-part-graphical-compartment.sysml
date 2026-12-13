// spec: Table 9 | Part with Graphical Compartment showing a standard interconnection view of part1 | p. 59
package Fixture {
    port def P1Def;
    port def P2Def;
    port def P3Def;
    port def P4Def;
    port def P5Def;
    port def P6Def;
    part def Part1;
    part def Part2 {
        port p2 : P2Def;
        port p3 : P3Def;
    }
    part def Part3 {
        port p4 : P4Def;
        port p5 : P5Def;
    }
    part part1 : Part1 {
        port p1 : P1Def;
        port p6 : P6Def;
        part part2 : Part2;
        part part3 : Part3;
        bind p1 = part2.p2;
        connect part2.p3 to part3.p4;
        bind part3.p5 = p6;
    }
    view fig : StandardViewDefinitions::InterconnectionView {
        expose part1;
    }
}
