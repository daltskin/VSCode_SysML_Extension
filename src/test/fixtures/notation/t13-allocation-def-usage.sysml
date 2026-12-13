// spec: Table 13 | Allocation Definition | p. 79
// spec: Table 13 | Allocation | p. 79
package Fixture {
    allocation def AllocationDef1;
    allocation allocation1 : AllocationDef1;
    view fig : StandardViewDefinitions::GeneralView {
        expose AllocationDef1;
        expose allocation1;
    }
}
