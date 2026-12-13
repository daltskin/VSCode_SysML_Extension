// spec: Table 15 | Actions Compartment | p. 89
// spec: Table 15 | Perform Actions Compartment | p. 89
// spec: Table 15 | Parameters Compartment | p. 89
package Fixture {
    action def ActionDef1;
    action def ActionDef2;
    action action10;
    part def Part0 {
        action action1 : ActionDef1 [1..*] ordered nonunique;
        perform action10;
        action action11 {
            action 'action11.1';
        }
        perform action action2 : ActionDef2;
    }
    action def ActionDef3 {
        in x : ActionDef1;
        out y : ActionDef2;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose Part0;
        expose ActionDef3;
    }
}
