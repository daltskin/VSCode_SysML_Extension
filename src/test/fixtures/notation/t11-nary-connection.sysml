// spec: Table 11 | Connection (n-ary with 3 ends) | p. 66
package Fixture {
    part def Part1;
    part def Part2;
    part def Part3;
    connection def ConnectionDef1 {
        end part end1 : Part1;
        end part end2 : Part2;
        end part end3 : Part3;
    }
    part context {
        part part1 : Part1;
        part part2 : Part2;
        part part3 : Part3;
        connection connection1 : ConnectionDef1
            connect (part1, part2, part3);
    }
    view fig : StandardViewDefinitions::InterconnectionView {
        expose context::*;
    }
}
