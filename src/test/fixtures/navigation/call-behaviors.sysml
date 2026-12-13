// Call behaviours: action usages typed by action definitions, as in
// SysML v1 tools; used by src/test/diagramNavigation.test.ts.
package CallTest {
    action def Brake {
        in item pedal; out item torque;
        action sense; action compute; action apply;
        first start then sense;
        first sense then compute;
        first compute then apply;
    }
    action def Steer;
    action def Drive {
        action accelerate;
        action brake : Brake;
        action emergency : Brake { action alarm; }
        perform action steer : Steer;
        first start then accelerate;
        first accelerate then brake;
        first brake then done;
    }
    action def Park {
        action hold : Brake;
    }
}
package Views {
    view overview : GeneralView {
        expose CallTest::*;
    }
}
