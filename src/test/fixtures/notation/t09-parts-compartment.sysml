// spec: Table 9 | Parts Compartment | p. 60
package Fixture {
    part def PartDef1;
    part def PartDef2;
    part def PartDef3R;
    part def PartDef9;
    part def Base {
        part part2 : PartDef2;
        part part3;
        part part8;
    }
    part def Container :> Base {
        part part1 : PartDef1 [1..*] ordered nonunique;
        part part3R : PartDef3R redefines part3;
        ref part part9 : PartDef9;
        part part10;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose Container;
    }
}
