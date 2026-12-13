// spec: Table 7 | Occurrence Definition | p. ?
// spec: Table 7 | Occurrence | p. ?
// spec: Table 7 | Occurrence (reference) | p. ?
// spec: Table 7 | Occurrences Compartment | p. ?
package Fixture {
    occurrence def OccurrenceDef1;
    occurrence occurrence1 : OccurrenceDef1;
    ref occurrence occurrence2 : OccurrenceDef1;
    occurrence def Container {
        occurrence occurrence3 : OccurrenceDef1;
        ref occurrence occurrence4 : OccurrenceDef1;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose OccurrenceDef1;
        expose occurrence1;
        expose occurrence2;
        expose Container;
    }
}
