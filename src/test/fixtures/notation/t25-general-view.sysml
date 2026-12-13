// spec: Table 25 | General View | p. 155
package Fixture {
    part def Part1;
    part part1 : Part1;
    action def Action1;
    action action1 : Action1;
    view def ViewDef1 :> StandardViewDefinitions::GeneralView;
    view view1 : ViewDef1 {
        view view1_1 {
            expose Part1;
        }
        view view1_2 {
            expose part1;
        }
        expose Action1;
        expose action1;
    }
}
