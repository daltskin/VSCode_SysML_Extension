// spec: Table 15 | Action Definition | p. 87
// spec: Table 15 | Action | p. 88
package Fixture {
    action def ActionDef1 {
        in x;
    }
    action action1 : ActionDef1;
    view fig : StandardViewDefinitions::GeneralView {
        expose ActionDef1;
        expose action1;
    }
}
