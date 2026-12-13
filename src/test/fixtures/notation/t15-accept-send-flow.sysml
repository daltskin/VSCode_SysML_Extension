// spec: Table 15 | Accept and Send Action Flow | p. 99
package Fixture {
    item def Scene;
    part camera {
        port viewPort;
        port displayPort;
        perform action takePicture {
            action trigger accept scene : Scene {
                in :>> receiver = viewPort;
            }
            then action focus {
                in item scene = trigger.scene;
                out item image;
            }
            succession flow from focus.image to shoot.image;
            action shoot {
                in item image;
                out item picture;
            }
            then action sendPicture send {
                in picture :>> payload = shoot.picture;
                // The row's text binds camera.displayPort; its figure binds the screen's port.
                in :>> sender = screen.displayPort;
            }
        }
    }
    part screen {
        port displayPort;
    }
    view fig : StandardViewDefinitions::ActionFlowView {
        expose camera;
        expose camera::takePicture;
        expose screen;
    }
}
