// spec: Table 25 | Tree View | p. 155
package Fixture {
    part def Vehicle;
    part def Axle;
    part def Wheel;
    part vehicle_b : Vehicle {
        part frontAxleAssembly {
            part frontAxle : Axle;
            part frontWheel : Wheel[2];
        }
        part rearAxleAssembly {
            part rearAxle : Axle;
            part rearWheel : Wheel[2];
        }
    }
    view def PartsTree :> StandardViewDefinitions::GeneralView {
        render Views::asTreeDiagram;
    }
    view vehiclePartsTree : PartsTree {
        expose vehicle_b::**;
    }
}
