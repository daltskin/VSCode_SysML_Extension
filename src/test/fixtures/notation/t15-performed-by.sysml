// spec: Table 15 | Performed By Compartment | p. 92
package Fixture {
    action takePicture;
    part camera {
        perform takePicture;
    }
    part phone {
        perform takePicture;
    }
    view fig : StandardViewDefinitions::GeneralView {
        expose takePicture;
    }
}
