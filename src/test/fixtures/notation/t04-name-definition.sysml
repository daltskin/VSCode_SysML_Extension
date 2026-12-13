// spec: Table 4 | Name Compartment - Definition (without and with short name) | p. 34
package Fixture {
    part def PartDef1;
    part def <PD2> PartDef2;
    view fig : StandardViewDefinitions::GeneralView {
        expose PartDef1;
        expose PartDef2;
    }
}
