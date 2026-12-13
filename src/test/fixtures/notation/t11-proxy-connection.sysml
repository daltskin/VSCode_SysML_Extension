// spec: Table 11 | Proxy Connection | p. 67
// The same model as "Nested Connection", drawn one level deep: the
// connection ends at proxies on part2 and part3.
// view-options: {"interconnectionDepth": 1}
package Fixture {
    connection def ConnectionDef1;
    part def Part2;
    part def Part3;
    part def Part4;
    part def Part5;
    part def Part1 {
        part part2 : Part2 {
            part part4 : Part4;
        }
        part part3 : Part3 {
            part part5 : Part5;
        }
        connection connection1 : ConnectionDef1
            connect part2.part4 to part3.part5;
    }
    view fig : StandardViewDefinitions::InterconnectionView {
        expose Part1;
    }
}
