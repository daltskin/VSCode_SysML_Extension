// Use cases in a General View (8.2.3.25), with their subject and actors (8.2.3.21).
package UseCases {
    part def Vehicle;
    part def Person;
    use case def StartEngine;
    use case def Drive {
        subject vehicle : Vehicle;
        actor driver : Person;
        actor passenger : Person;
        include use case start : StartEngine;
    }
    view overview : StandardViewDefinitions::GeneralView {
        expose UseCases::**;
    }
}
