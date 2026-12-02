const errorResponse = (description, example) => ({
    description,
    content: { "application/json": { schema: { $ref: "#/components/schemas/Error" }, example: { error: example } } }
});

const okArray = (description, itemRef) => ({
    description,
    content: { "application/json": { schema: { type: "array", items: { $ref: `#/components/schemas/${itemRef}` } } } }
});

const idParameter = {
    name: "id", in: "path", required: true, description: "Numeric resource ID",
    schema: { type: "integer", example: 1 }
};

const secured = [{ bearerAuth: [] }];

module.exports = {
    openapi: "3.0.3",
    info: {
        title: "Taxi Service API",
        version: "1.0.0",
        description: "REST API for customer accounts, taxi trips, drivers, payments and current weather. Customers can access their own records; admin routes require the admin role."
    },
    servers: [
        { url: "/", description: "Current host" },
        { url: "http://localhost:3000", description: "Local development" }
    ],
    tags: [
        { name: "Authentication" }, { name: "Passengers" }, { name: "Drivers" },
        { name: "Cars" }, { name: "Trips" }, { name: "Payments" }, { name: "Weather" }
    ],
    components: {
        securitySchemes: {
            bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "Paste the JWT returned by POST /auth/login. Swagger adds the Bearer prefix." }
        },
        schemas: {
            Error: { type: "object", properties: { error: { type: "string", example: "Invalid request" } } },
            User: {
                type: "object", properties: {
                    id: { type: "integer", example: 4 }, name: { type: "string", example: "Aigerim" },
                    email: { type: "string", format: "email", example: "aigerim@example.com" }, role: { type: "string", enum: ["customer", "admin"] }
                }
            },
            AuthInput: {
                type: "object", required: ["email", "password"], properties: {
                    name: { type: "string", example: "Aigerim" }, email: { type: "string", format: "email", example: "aigerim@example.com" },
                    password: { type: "string", format: "password", example: "example-password" }
                }
            },
            Passenger: { type: "object", properties: { id: { type: "integer" }, name: { type: "string" }, phone: { type: "string" }, email: { type: "string" }, rating: { type: "number" } } },
            DriverInput: { type: "object", required: ["name", "phone", "license_number"], properties: { name: { type: "string", example: "Dana" }, phone: { type: "string", example: "+77001234567" }, license_number: { type: "string", example: "DRV003" } } },
            Driver: { allOf: [{ $ref: "#/components/schemas/DriverInput" }, { type: "object", properties: { id: { type: "integer" }, status: { type: "string", example: "available" } } }] },
            TripInput: { type: "object", required: ["pickup_address", "destination_address"], properties: { passenger_id: { type: "integer", description: "Admin only; customers always use their own passenger profile", example: 1 }, pickup_address: { type: "string", example: "Abay Avenue, Almaty" }, destination_address: { type: "string", example: "Airport, Almaty" }, distance: { type: "number", example: 18.5 } } },
            TripUpdate: { type: "object", properties: { driver_id: { type: "integer", nullable: true, example: 1 }, pickup_address: { type: "string" }, destination_address: { type: "string" }, distance: { type: "number" }, status: { type: "string", enum: ["waiting", "accepted", "in_progress", "completed", "cancelled"] } } },
            Trip: { type: "object", properties: { id: { type: "integer", example: 12 }, passenger_id: { type: "integer", example: 1 }, driver_id: { type: "integer", nullable: true }, pickup_address: { type: "string" }, destination_address: { type: "string" }, distance: { type: "number" }, price: { type: "number", example: 2775 }, status: { type: "string", example: "waiting" } } },
            PaymentInput: { type: "object", required: ["trip_id", "amount", "method"], properties: { trip_id: { type: "integer", example: 12 }, amount: { type: "number", example: 2775 }, method: { type: "string", enum: ["cash", "card"] } } },
            Payment: { type: "object", properties: { id: { type: "integer" }, trip_id: { type: "integer" }, amount: { type: "number" }, method: { type: "string" }, status: { type: "string", example: "paid" } } },
            Weather: { type: "object", properties: { city: { type: "string", example: "Almaty" }, temperature: { type: "number", example: 12 }, windSpeed: { type: "number", example: 5 }, weatherCode: { type: "integer", example: 3 } } }
        }
    },
    paths: {
        "/auth/register": {
            post: {
                tags: ["Authentication"],
                summary: "Register a customer",
                description: "Creates a customer account, hashes its password and creates a linked passenger record. Duplicate email returns 400.",
                requestBody: {
                    required: true,
                    content: { "application/json": { schema: { $ref: "#/components/schemas/AuthInput" }, example: { name: "Aigerim", email: "aigerim@example.com", password: "example-password" } } }
                },
                responses: {
                    "201": { description: "Customer created", content: { "application/json": { example: { message: "Customer registered", user: { id: 4, name: "Aigerim", email: "aigerim@example.com" } } } } },
                    "400": errorResponse("Invalid fields or duplicate email", "An account with this email already exists"),
                    "500": errorResponse("Server error", "Internal server error")
                }
            }
        },
        "/auth/login": {
            post: {
                tags: ["Authentication"],
                summary: "Log in and receive a JWT",
                description: "Returns a token for API clients and also sets the browser HTTP-only cookie. Passwords are never returned.",
                requestBody: {
                    required: true,
                    content: { "application/json": { schema: { $ref: "#/components/schemas/AuthInput" }, example: { email: "aigerim@example.com", password: "example-password" } } }
                },
                responses: {
                    "200": { description: "Login succeeded", content: { "application/json": { example: { message: "Login successful", token: "eyJ...", user: { id: 4, name: "Aigerim", email: "aigerim@example.com", role: "customer" } } } } },
                    "400": errorResponse("Missing fields", "Email and password are required"),
                    "401": errorResponse("Credentials are incorrect", "Email or password is incorrect"),
                    "500": errorResponse("Server error", "Internal server error")
                }
            }
        },
        "/api/auth/profile": { get: { tags: ["Authentication"], summary: "Get the signed-in user's profile", security: secured, responses: { "200": { description: "Profile", content: { "application/json": { example: { user: { id: 4, name: "Aigerim", email: "aigerim@example.com", role: "customer" } } } }, "401": errorResponse("Missing, invalid or expired JWT", "Authentication required") } } } },
        "/api/passengers": { get: { tags: ["Passengers"], summary: "List passengers", description: "Admins see all passengers; customers see only their own passenger record.", security: secured, responses: { "200": okArray("Passenger records", "Passenger"), "401": errorResponse("Missing or invalid JWT", "Authentication required"), "500": errorResponse("Database error", "Database error") } } },
        "/api/passengers/{id}": { get: { tags: ["Passengers"], summary: "Get a passenger", security: secured, parameters: [idParameter], responses: { "200": { description: "Passenger", content: { "application/json": { schema: { $ref: "#/components/schemas/Passenger" } } } }, "401": errorResponse("Missing or invalid JWT", "Authentication required"), "404": errorResponse("Passenger not found or not owned", "Passenger not found"), "500": errorResponse("Database error", "Database error") } } },
        "/api/drivers": {
            get: { tags: ["Drivers"], summary: "List drivers", responses: { "200": okArray("Driver records", "Driver"), "500": errorResponse("Database error", "Database error") } },
            post: { tags: ["Drivers"], summary: "Create a driver (admin)", security: secured, requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/DriverInput" }, example: { name: "Dana", phone: "+77001234567", license_number: "DRV003" } } } }, responses: { "201": { description: "Driver created", content: { "application/json": { schema: { $ref: "#/components/schemas/Driver" } } } }, "400": errorResponse("Missing fields", "Name, phone and license_number are required"), "401": errorResponse("Missing or invalid JWT", "Authentication required"), "403": errorResponse("Admin role required", "Administrator access required"), "409": errorResponse("Phone or license already exists", "Phone or license number already exists"), "500": errorResponse("Database error", "Could not create driver") } }
        },
        "/api/cars": { get: { tags: ["Cars"], summary: "List cars", responses: { "200": { description: "Cars with driver names", content: { "application/json": { example: [{ id: 1, driver_id: 1, brand: "Toyota", model: "Camry", plate_number: "777ABC02", driver_name: "Dias" }] } } }, "500": errorResponse("Database error", "Database error") } } },
        "/api/trips": {
            get: {
                tags: ["Trips"],
                summary: "List trips",
                description: "Customers see only their own trips; admins see all trips.",
                security: secured,
                responses: {
                    "200": okArray("Trips", "Trip"),
                    "401": errorResponse("Missing or invalid JWT", "Authentication required"),
                    "500": errorResponse("Database error", "Database error")
                }
            },
            post: {
                tags: ["Trips"],
                summary: "Book a trip",
                description: "Customers book for their own passenger record. Admins may provide passenger_id.",
                security: secured,
                requestBody: {
                    required: true,
                    content: { "application/json": { schema: { $ref: "#/components/schemas/TripInput" }, example: { pickup_address: "Abay Avenue, Almaty", destination_address: "Airport, Almaty", distance: 18.5 } } }
                },
                responses: {
                    "201": { description: "Trip created", content: { "application/json": { example: { message: "Trip created", trip: { id: 12, passenger_id: 1, pickup_address: "Abay Avenue, Almaty", destination_address: "Airport, Almaty", distance: 18.5, price: 2775, status: "waiting" } } } } },
                    "400": errorResponse("Invalid trip details", "Required fields are missing"),
                    "401": errorResponse("Missing or invalid JWT", "Authentication required"),
                    "404": errorResponse("Passenger profile not found", "Passenger profile not found"),
                    "500": errorResponse("Database error", "Database error")
                }
            }
        },
        "/api/trips/{id}": {
            get: { tags: ["Trips"], summary: "Get a trip", description: "Customers can access their own trip; admins can access any trip.", security: secured, parameters: [idParameter], responses: { "200": { description: "Trip details", content: { "application/json": { schema: { $ref: "#/components/schemas/Trip" } } } }, "400": errorResponse("Invalid ID", "Trip ID must be a number"), "401": errorResponse("Missing or invalid JWT", "Authentication required"), "403": errorResponse("Not your trip", "You cannot access this trip"), "404": errorResponse("Trip not found", "Trip not found"), "500": errorResponse("Database error", "Database error") } },
            put: { tags: ["Trips"], summary: "Update a trip (admin)", description: "Update status, assign a driver, or edit trip details.", security: secured, parameters: [idParameter], requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/TripUpdate" }, example: { driver_id: 1, status: "accepted" } } } }, responses: { "200": { description: "Trip updated", content: { "application/json": { schema: { $ref: "#/components/schemas/Trip" } } } }, "400": errorResponse("Invalid input", "Invalid trip status"), "401": errorResponse("Missing or invalid JWT", "Authentication required"), "403": errorResponse("Admin role required", "Administrator access required"), "404": errorResponse("Trip or driver not found", "Trip not found"), "500": errorResponse("Database error", "Database error") } },
            delete: { tags: ["Trips"], summary: "Delete a trip (admin)", security: secured, parameters: [idParameter], responses: { "200": { description: "Trip deleted", content: { "application/json": { example: { message: "Trip deleted" } } }, "401": errorResponse("Missing or invalid JWT", "Authentication required"), "403": errorResponse("Admin role required", "Administrator access required"), "404": errorResponse("Trip not found", "Trip not found"), "500": errorResponse("Database error", "Database error") } }
        },
        },
        "/api/trips/{id}/xml": { get: { tags: ["Trips"], summary: "Get a trip as XML", description: "Customers can read their own trip; admins can read any trip.", security: secured, parameters: [idParameter], responses: { "200": { description: "XML trip document", content: { "application/xml": { example: "<trip><id>12</id><status>waiting</status></trip>" } } }, "401": errorResponse("Missing or invalid JWT", "Authentication required"), "403": errorResponse("Not your trip", "You cannot access this trip"), "404": { description: "Trip not found" }, "500": errorResponse("Database error", "Database error") } } },
        "/api/payments": {
            get: { tags: ["Payments"], summary: "List payments", description: "Customers see payments for their trips; admins see all payments.", security: secured, responses: { "200": okArray("Payments", "Payment"), "401": errorResponse("Missing or invalid JWT", "Authentication required"), "500": errorResponse("Database error", "Database error") } },
            post: { tags: ["Payments"], summary: "Pay for a trip", description: "Customers can pay only for their own trip. Amount must equal the trip price. Each trip can be paid once.", security: secured, requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/PaymentInput" }, example: { trip_id: 12, amount: 2775, method: "card" } } } }, responses: { "201": { description: "Payment recorded", content: { "application/json": { schema: { $ref: "#/components/schemas/Payment" } } } }, "400": errorResponse("Invalid amount or fields", "Payment amount must match the trip price"), "401": errorResponse("Missing or invalid JWT", "Authentication required"), "404": errorResponse("Trip not found", "Trip not found"), "409": errorResponse("Trip already paid", "Payment for this trip already exists"), "500": errorResponse("Database error", "Could not create payment") } }
        },
        "/api/weather": {
            get: {
                tags: ["Weather"],
                summary: "Get current weather by city",
                description: "Looks up the city with Open-Meteo Geocoding and returns its current weather.",
                parameters: [
                    {
                        name: "city",
                        in: "query",
                        required: true,
                        description: "City to look up",
                        schema: { type: "string", example: "Almaty" }
                    }
                ],
                responses: {
                    "200": {
                        description: "Current weather returned",
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/Weather" },
                                example: { city: "Almaty", temperature: 6.6, windSpeed: 7, weatherCode: 53 }
                            }
                        }
                    },
                    "400": errorResponse("Bad request: city is missing", "The city query parameter is required"),
                    "404": errorResponse("City not found", "City not found: Almaty"),
                    "502": errorResponse("Bad gateway: external weather service unavailable", "Weather service is temporarily unavailable")
                }
            }
        }
    }
};
