// spec: Table 15 | Perform Actions Swimlanes | p. 90
package Fixture {
    part def PartDef0;
    part def PartDef1;
    part def PartDef2;
    part part0 : PartDef0 {
        perform action0;
        part part1 : PartDef1 {
            perform action0.action1;
            perform action0.action4;
        }
        part part2 : PartDef2 {
            perform action0.action2;
            perform action0.action3;
        }
    }
    action action0 {
        action action1;
        action action2;
        action action3;
        action action4;
        first start then action1;
        first action1 then action2;
        first action2 then action3;
        first action3 then action4;
        first action4 then done;
    }
    view part0ActionFlowView2 : StandardViewDefinitions::ActionFlowView {
        expose action0;
    }
}
