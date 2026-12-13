// spec: Table 25 | Nested View | p. 156
// The figure's end label "2" and its ProjectInfo block are not reproduced (connection end multiplicities and metadata values are not reported by the language server).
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
    view vehiclePartsInterconnection : PartsInterconnection {
        expose vehicle_b::**;
        filter @SysML::PartUsage or @SysML::ConnectionUsage;
    }
}
