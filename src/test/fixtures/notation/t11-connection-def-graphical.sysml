// spec: Table 11 | Connection Definition (as a line between its end definitions) | p. 65
// spec: Table 11 | Connection Definition (with direction indication) | p. 65
package Fixture {
    part def Part1;
    part def Part2;
    connection def ConnectionDef1 {
        end [0..1] part end1 : Part1;
        end [1..*] part end2 : Part2;
    }
    connection def ConnectionDef2 {
        end [1..1] part sourceEnd : Part1;
        end [1..*] part targetEnd : Part2;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose Part1;
        expose Part2;
        expose ConnectionDef1;
        expose ConnectionDef2;
    }
}
