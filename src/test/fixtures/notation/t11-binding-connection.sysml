// spec: Table 11 | Binding Connection | p. 67
package Fixture {
    part def Part1;
    part def Part2;
    part def Part3;
    part def Part4;
    part part1 : Part1 {
        part part2 : Part2 {
            ref part part4R : Part4;
        }
        part part3 : Part3 {
            part part4 : Part4;
        }
        bind part2.part4R = part3.part4;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose part1::**;
    }
}
