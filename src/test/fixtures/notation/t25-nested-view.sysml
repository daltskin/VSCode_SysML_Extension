// spec: Table 25 | Nested View | p. 156
// The figure's end label "2" is not reproduced (connection end multiplicities are not reported by the language server).
// The ProjectInfo block uses the metadata definition of the note to the figure.
package Fixture {
    part def Vehicle;
    part def Axle;
    part def Wheel;
    part vehicle_b : Vehicle {
        attribute mass : ScalarValues::Real;
        part frontAxleAssembly {
            part frontAxle : Axle;
            part frontWheel : Wheel[2];
            connect frontAxle to frontWheel;
        }
        part rearAxleAssembly {
            part rearAxle : Axle;
            part rearWheel : Wheel[2];
            connect rearAxle to rearWheel;
        }
    }
    view def PartsInterconnection :> StandardViewDefinitions::GeneralView {
        render Views::asInterconnectionDiagram;
    }
    enum def StatusKind { Draft; Approved; }
    metadata def ProjectInfo {
        attribute projectName : ScalarValues::String;
        attribute modifiedAt : ScalarValues::String;
        attribute author : ScalarValues::String;
        attribute status : StatusKind;
    }
    view vehiclePartsInterconnection : PartsInterconnection {
        @ProjectInfo {
            modifiedAt = "2024-06-05";
            status = StatusKind::Draft;
            projectName = "My Project XYZ";
            author = "John Doe";
        }
        expose vehicle_b::**;
        filter @SysML::PartUsage or @SysML::ConnectionUsage;
    }
}
