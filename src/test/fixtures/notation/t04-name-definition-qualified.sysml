// spec: Table 4 | Name Compartment - Definition (qualified name) | p. 34
package Fixture {
    package Package1 {
        package Package2 {
            part def PartDef3;
        }
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose Package1::Package2::PartDef3;
    }
}
