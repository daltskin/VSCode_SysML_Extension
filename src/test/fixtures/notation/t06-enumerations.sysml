// spec: Table 6 | Enumeration Definition | p. ?
// spec: Table 6 | Enums Compartment | p. ?
package Fixture {
    enum def EnumDef1 {
        enum literal1;
        enum literal2;
        enum literal3;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose EnumDef1;
    }
}
