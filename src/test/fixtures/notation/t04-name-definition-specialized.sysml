// spec: Table 4 | Name Compartment - Definition (specialization and aliases) | p. 34
// The figure shows «part def» while its textual notation declares the definition abstract; this fixture follows the figure.
package Fixture {
    part def PartDef0;
    part def PartDef1 :> PartDef0;
    package P {
        alias PartDefAlias1 for PartDef1;
    }
    package Q {
        alias PartDefAlias2 for PartDef1;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose PartDef1;
    }
}
