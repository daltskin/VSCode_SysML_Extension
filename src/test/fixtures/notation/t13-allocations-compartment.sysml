// spec: Table 13 | Allocations Compartment | p. 79
package Fixture {
    part part1 {
        part part1a;
    }
    part part2 {
        part part2a;
    }
    part part3 {
        allocate part1.part1a to part3;
        allocate part3 to part2.part2a;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose part3;
    }
}
