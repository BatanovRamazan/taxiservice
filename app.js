const express = require("express");
const path = require("path");
const { engine } = require("express-handlebars");
require("dotenv").config();
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

const db = require("./database");
const { authenticate, optionalAuth, adminOnly, cookieName } = require("./middleware/auth");
const swaggerUi = require("swagger-ui-express");
const swaggerJsdoc = require("swagger-jsdoc");
const apiDocumentation = require("./docs/openapi");

const app = express();
const PORT = process.env.PORT || 3000;


// View Engine
app.engine(
    "handlebars",
    engine({
        defaultLayout: "main",
        helpers: {
            isAdmin: (role) => role === "admin",
            eq: (left, right) => String(left) === String(right)
        }
    })
);

app.set("view engine", "handlebars");

app.set(
    "views",
    path.join(__dirname, "views")
);


// Middleware
app.use(express.json());

app.use(
    express.urlencoded({
        extended: true
    })
);

app.use(
    express.static(
        path.join(__dirname, "public")
    )
);


// Logging
app.use((req, res, next) => {

    console.log(req.method, req.url);

    next();
});

app.use(optionalAuth);

function issueToken(user) {
    return jwt.sign(
        { id: user.id, name: user.name, email: user.email, role: user.role },
        process.env.JWT_SECRET || "local-development-secret-change-me",
        { expiresIn: "1d" }
    );
}

function setAuthCookie(res, token) {
    res.cookie(cookieName, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: 24 * 60 * 60 * 1000
    });
}

function isApi(req) {
    return req.path.startsWith("/api/") || req.path.startsWith("/auth/");
}

function getPassengerId(user, callback) {
    db.get("SELECT id FROM passengers WHERE user_id = ?", [user.id], (err, passenger) => {
        callback(err, passenger ? passenger.id : null);
    });
}

const swaggerSpec = swaggerJsdoc({
    definition: apiDocumentation,
    apis: []
});
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

function safeMessage(res, req, status, title, message, link, linkText) {
    if (isApi(req)) return res.status(status).json({ error: message });
    return res.status(status).render("message", { title, message, link, linkText });
}

function attachPassenger(user, callback) {
    db.get("SELECT id, user_id FROM passengers WHERE email = ?", [user.email], (err, passenger) => {
        if (err) return callback(err);
        if (passenger) {
            return db.run("UPDATE passengers SET user_id = ? WHERE id = ?", [user.id, passenger.id], callback);
        }

        db.run(
            "INSERT INTO passengers (name, phone, email, user_id) VALUES (?, ?, ?, ?)",
            [user.name, `ACCOUNT-${user.id}`, user.email, user.id],
            callback
        );
    });
}

app.get("/register", (req, res) => {
    if (req.user) return res.redirect("/profile");
    res.render("register", { title: "Register" });
});

app.post(["/register", "/api/auth/register", "/auth/register"], async (req, res, next) => {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (!name || !email || !password) {
        return safeMessage(res, req, 400, "Registration", "Name, email and password are required.", "/register", "Try again");
    }
    if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 6) {
        return safeMessage(res, req, 400, "Registration", "Enter a valid email and a password of at least 6 characters.", "/register", "Try again");
    }

    try {
        const hash = await bcrypt.hash(password, 10);
        db.run(
            "INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, 'customer')",
            [name, email, hash],
            function (err) {
                if (err) {
                    if (err.code && err.code.startsWith("SQLITE_CONSTRAINT")) {
                        return safeMessage(res, req, 400, "Registration", "An account with this email already exists.", "/register", "Try again");
                    }
                    return next(err);
                }

                const user = { id: this.lastID, name, email };
                attachPassenger(user, (passengerError) => {
                    if (passengerError) return next(passengerError);
                    if (isApi(req)) return res.status(201).json({ message: "Customer registered", user });
                    return res.status(201).render("message", {
                        title: "Account created",
                        message: "Your customer account is ready. Log in to book a taxi.",
                        link: "/login",
                        linkText: "Log in"
                    });
                });
            }
        );
    } catch (error) {
        next(error);
    }
});

app.get("/login", (req, res) => {
    if (req.user) return res.redirect("/profile");
    res.render("login", { title: "Login" });
});

app.post(["/login", "/api/auth/login", "/auth/login"], (req, res) => {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (!email || !password) {
        return safeMessage(res, req, 400, "Login", "Email and password are required.", "/login", "Try again");
    }

    db.get("SELECT id, name, email, password, role FROM users WHERE email = ?", [email], async (err, user) => {
        if (err) return res.status(500).json({ error: "Database error" });
        let valid = false;
        try {
            valid = user ? await bcrypt.compare(password, user.password) : false;
        } catch (error) {
            return res.status(500).json({ error: "Could not verify credentials" });
        }
        if (!valid) {
            return safeMessage(res, req, 401, "Login failed", "Email or password is incorrect.", "/login", "Try again");
        }

        const token = issueToken(user);
        setAuthCookie(res, token);
        if (isApi(req)) return res.status(200).json({ message: "Login successful", token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
        return res.redirect("/profile");
    });
});

app.post("/logout", (req, res) => {
    res.clearCookie(cookieName, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
    res.redirect("/");
});

app.get("/profile", authenticate, (req, res) => {
    res.render("profile", { title: "Profile", profile: req.user });
});

app.get("/api/auth/profile", authenticate, (req, res) => {
    res.status(200).json({ user: req.user });
});

app.get("/book", authenticate, (req, res) => {
    res.render("book", { title: "Book a Taxi" });
});

app.post("/book", authenticate, (req, res) => {
    const pickup = String(req.body.pickup_address || "").trim();
    const destination = String(req.body.destination_address || "").trim();
    const distance = Number(req.body.distance);
    if (!pickup || !destination || !Number.isFinite(distance) || distance <= 0) {
        return safeMessage(res, req, 400, "Booking", "Enter both addresses and a distance greater than zero.", "/book", "Try again");
    }

    db.get("SELECT id FROM passengers WHERE user_id = ?", [req.user.id], (err, passenger) => {
        if (err) return res.status(500).send("Database error");
        if (!passenger) return res.status(404).send("Passenger profile not found");
        db.run(
            "INSERT INTO trips (passenger_id, pickup_address, destination_address, distance, price, status) VALUES (?, ?, ?, ?, ?, 'waiting')",
            [passenger.id, pickup, destination, distance, distance * 150],
            function (insertError) {
                if (insertError) return res.status(500).send("Could not create trip");
                res.redirect("/my-trips");
            }
        );
    });
});

app.get("/my-trips", authenticate, (req, res) => {
    const sql = `
        SELECT trips.*, drivers.name AS driver_name
        FROM trips
        JOIN passengers ON trips.passenger_id = passengers.id
        LEFT JOIN drivers ON trips.driver_id = drivers.id
        WHERE passengers.user_id = ?
        ORDER BY trips.id DESC
    `;
    db.all(sql, [req.user.id], (err, trips) => {
        if (err) return res.status(500).send("Database error");
        res.render("my-trips", { title: "My Trips", trips });
    });
});

app.get("/admin", authenticate, adminOnly, (req, res) => {
    const tripsSql = `
        SELECT trips.*, passengers.name AS passenger_name, drivers.name AS driver_name
        FROM trips
        LEFT JOIN passengers ON trips.passenger_id = passengers.id
        LEFT JOIN drivers ON trips.driver_id = drivers.id
        ORDER BY trips.id DESC
    `;
    db.all(tripsSql, [], (tripError, trips) => {
        if (tripError) return res.status(500).send("Database error");
        db.all("SELECT * FROM drivers ORDER BY id DESC", [], (driverError, drivers) => {
            if (driverError) return res.status(500).send("Database error");
            res.render("admin", { title: "Admin", trips, drivers });
        });
    });
});

app.get("/drivers", authenticate, adminOnly, (req, res) => {
    db.all("SELECT * FROM drivers ORDER BY id DESC", [], (err, drivers) => {
        if (err) return res.status(500).send("Database error");
        res.render("drivers", { title: "Drivers", drivers });
    });
});

app.post("/admin/drivers", authenticate, adminOnly, (req, res) => {
    const { name, phone, license_number } = req.body;
    if (!name || !phone || !license_number) return safeMessage(res, req, 400, "Add driver", "Name, phone and license number are required.", "/admin", "Try again");
    db.run("INSERT INTO drivers (name, phone, license_number) VALUES (?, ?, ?)", [String(name).trim(), String(phone).trim(), String(license_number).trim()], (err) => {
        const conflict = err && err.code && err.code.startsWith("SQLITE_CONSTRAINT");
        if (err) return safeMessage(res, req, conflict ? 409 : 500, "Add driver", conflict ? "Phone or license number already exists." : "Could not add driver.", "/admin", "Return to admin");
        res.redirect("/admin");
    });
});

app.post("/admin/trips/:id", authenticate, adminOnly, (req, res) => {
    const id = Number(req.params.id);
    const status = String(req.body.status || "");
    const driverId = req.body.driver_id ? Number(req.body.driver_id) : null;
    const allowed = ["waiting", "accepted", "in_progress", "completed", "cancelled"];
    if (!Number.isInteger(id) || !allowed.includes(status) || (driverId !== null && !Number.isInteger(driverId))) {
        return safeMessage(res, req, 400, "Update trip", "Choose a valid status and driver.", "/admin", "Return to admin");
    }
    const saveTrip = () => db.run("UPDATE trips SET status = ?, driver_id = ? WHERE id = ?", [status, driverId, id], function (err) {
        if (err) return safeMessage(res, req, 500, "Update trip", "Could not update trip.", "/admin", "Return to admin");
        if (!this.changes) return safeMessage(res, req, 404, "Update trip", "Trip not found.", "/admin", "Return to admin");
        res.redirect("/admin");
    });
    if (driverId === null) return saveTrip();
    db.get("SELECT id FROM drivers WHERE id = ?", [driverId], (err, driver) => {
        if (err) return res.status(500).send("Database error");
        if (!driver) return safeMessage(res, req, 404, "Update trip", "Driver not found.", "/admin", "Return to admin");
        saveTrip();
    });
});

app.post("/admin/trips/:id/delete", authenticate, adminOnly, (req, res) => {
    db.run("DELETE FROM trips WHERE id = ?", [Number(req.params.id)], function (err) {
        if (err) return res.status(500).send("Could not delete trip");
        if (!this.changes) return res.status(404).send("Trip not found");
        res.redirect("/admin");
    });
});

app.get("/payments", authenticate, (req, res) => {
    const sql = `
        SELECT trips.id, trips.price, trips.pickup_address, trips.destination_address
        FROM trips
        JOIN passengers ON trips.passenger_id = passengers.id
        LEFT JOIN payments ON payments.trip_id = trips.id
        WHERE passengers.user_id = ? AND payments.id IS NULL
        ORDER BY trips.id DESC
    `;
    db.all(sql, [req.user.id], (err, trips) => {
        if (err) return res.status(500).send("Database error");
        res.render("payments", { title: "Payments", trips });
    });
});

app.post("/payments", authenticate, (req, res) => {
    const tripId = Number(req.body.trip_id);
    const method = String(req.body.method || "");
    if (!Number.isInteger(tripId) || !["card", "cash"].includes(method)) return safeMessage(res, req, 400, "Payment", "Choose a trip and a valid payment method.", "/payments", "Try again");
    const sql = `
        SELECT trips.id, trips.price FROM trips
        JOIN passengers ON trips.passenger_id = passengers.id
        WHERE trips.id = ? AND passengers.user_id = ?
    `;
    db.get(sql, [tripId, req.user.id], (err, trip) => {
        if (err) return res.status(500).send("Database error");
        if (!trip) return safeMessage(res, req, 404, "Payment", "Trip not found.", "/payments", "Return to payments");
        db.run("INSERT INTO payments (trip_id, amount, method, status) VALUES (?, ?, ?, 'paid')", [trip.id, trip.price, method], (paymentError) => {
            const duplicate = paymentError && paymentError.code && paymentError.code.startsWith("SQLITE_CONSTRAINT");
            if (paymentError) return safeMessage(res, req, duplicate ? 409 : 500, "Payment", duplicate ? "This trip already has a payment." : "Could not register payment.", "/payments", "Return to payments");
            res.redirect("/my-trips");
        });
    });
});


// Home page
app.get("/", (req, res) => {

    res.render("home", {
        title: "Taxi Service"
    });

});


// Trips page
app.get("/trips", authenticate, adminOnly, (req, res) => {

    const sql = `
        SELECT
            trips.id,
            trips.pickup_address,
            trips.destination_address,
            trips.distance,
            trips.price,
            trips.status,
            trips.created_at,
            passengers.name AS passenger_name,
            drivers.name AS driver_name

        FROM trips

        LEFT JOIN passengers
        ON trips.passenger_id = passengers.id

        LEFT JOIN drivers
        ON trips.driver_id = drivers.id

        ORDER BY trips.id DESC
    `;


    db.all(
        sql,
        [],
        (err, rows) => {

            if (err) {

                return res.status(500).send(
                    "Database error"
                );
            }


            res.render("trips", {
                title: "Trips",
                trips: rows
            });

        }
    );

});


// Get all passengers
app.get("/api/passengers", authenticate, (req, res) => {

    const sql = req.user.role === "admin"
        ? "SELECT * FROM passengers"
        : "SELECT * FROM passengers WHERE user_id = ?";
    const params = req.user.role === "admin" ? [] : [req.user.id];

    db.all(
        sql,
        params,
        (err, rows) => {

            if (err) {

                return res.status(500).json({
                    error: "Database error"
                });
            }


            res.status(200).json(rows);

        }
    );

});


// Get one passenger
app.get("/api/passengers/:id", authenticate, (req, res) => {

    const id = Number(req.params.id);


    db.get(
        req.user.role === "admin"
            ? "SELECT * FROM passengers WHERE id = ?"
            : "SELECT * FROM passengers WHERE id = ? AND user_id = ?",
        req.user.role === "admin" ? [id] : [id, req.user.id],
        (err, passenger) => {

            if (err) {

                return res.status(500).json({
                    error: "Database error"
                });
            }


            if (!passenger) {

                return res.status(404).json({
                    error: "Passenger not found"
                });
            }


            res.status(200).json(passenger);

        }
    );

});


// Get all drivers
app.get("/api/drivers", (req, res) => {

    db.all(
        "SELECT * FROM drivers",
        [],
        (err, rows) => {

            if (err) {

                return res.status(500).json({
                    error: "Database error"
                });
            }


            res.status(200).json(rows);

        }
    );

});

app.post("/api/drivers", authenticate, adminOnly, (req, res) => {
    const { name, phone, license_number } = req.body;
    if (!name || !phone || !license_number) {
        return res.status(400).json({ error: "Name, phone and license_number are required" });
    }
    db.run(
        "INSERT INTO drivers (name, phone, license_number) VALUES (?, ?, ?)",
        [String(name).trim(), String(phone).trim(), String(license_number).trim()],
        function (err) {
            if (err) {
                const conflict = err.code && err.code.startsWith("SQLITE_CONSTRAINT");
                return res.status(conflict ? 409 : 500).json({ error: conflict ? "Phone or license number already exists" : "Could not create driver" });
            }
            res.status(201).json({ id: this.lastID, name, phone, license_number, status: "available" });
        }
    );
});


// Get all cars
app.get("/api/cars", (req, res) => {

    const sql = `
        SELECT
            cars.*,
            drivers.name AS driver_name

        FROM cars

        JOIN drivers
        ON cars.driver_id = drivers.id
    `;


    db.all(
        sql,
        [],
        (err, rows) => {

            if (err) {

                return res.status(500).json({
                    error: "Database error"
                });
            }


            res.status(200).json(rows);

        }
    );

});


// Get all trips
app.get("/api/trips", authenticate, (req, res) => {

    const sql = `
        SELECT
            trips.*,
            passengers.name AS passenger_name,
            drivers.name AS driver_name

        FROM trips

        LEFT JOIN passengers
        ON trips.passenger_id = passengers.id

        LEFT JOIN drivers
        ON trips.driver_id = drivers.id

        ${req.user.role === "admin" ? "" : "WHERE passengers.user_id = ?"}
        ORDER BY trips.id
    `;


    db.all(
        sql,
        req.user.role === "admin" ? [] : [req.user.id],
        (err, rows) => {

            if (err) {

                return res.status(500).json({
                    error: "Database error"
                });
            }


            res.status(200).json(rows);

        }
    );

});


// Get trip as XML
app.get("/api/trips/:id/xml", authenticate, (req, res) => {

    const id = Number(req.params.id);


    db.get(
        "SELECT * FROM trips WHERE id = ?",
        [id],
        (err, trip) => {

            if (err) {

                return res.status(500).send(
                    "Database error"
                );
            }


            if (!trip) {

                return res
                    .status(404)
                    .type("application/xml")
                    .send(`
                        <error>
                            Trip not found
                        </error>
                    `);
            }


            const sendXml = () => res
                .status(200)
                .type("application/xml")
                .send(`
                    <trip>
                        <id>${trip.id}</id>
                        <passenger_id>${trip.passenger_id}</passenger_id>
                        <driver_id>${trip.driver_id || ""}</driver_id>
                        <pickup_address>${trip.pickup_address}</pickup_address>
                        <destination_address>${trip.destination_address}</destination_address>
                        <distance>${trip.distance || 0}</distance>
                        <price>${trip.price || 0}</price>
                        <status>${trip.status}</status>
                    </trip>
                `);

            if (req.user.role === "admin") return sendXml();
            db.get("SELECT user_id FROM passengers WHERE id = ?", [trip.passenger_id], (ownerError, passenger) => {
                if (ownerError) return res.status(500).json({ error: "Database error" });
                if (!passenger || passenger.user_id !== req.user.id) return res.status(403).json({ error: "You cannot access this trip" });
                sendXml();
            });

        }
    );

});


// Get one trip
app.get("/api/trips/:id", authenticate, (req, res) => {

    const id = Number(req.params.id);


    if (!Number.isInteger(id)) {

        return res.status(400).json({
            error: "Trip ID must be a number"
        });
    }


    const sql = `
        SELECT
            trips.*,
            passengers.name AS passenger_name,
            drivers.name AS driver_name

        FROM trips

        LEFT JOIN passengers
        ON trips.passenger_id = passengers.id

        LEFT JOIN drivers
        ON trips.driver_id = drivers.id

        WHERE trips.id = ?
    `;


    db.get(
        sql,
        [id],
        (err, trip) => {

            if (err) {

                return res.status(500).json({
                    error: "Database error"
                });
            }


            if (!trip) {

                return res.status(404).json({
                    error: "Trip not found"
                });
            }


            if (req.user.role === "admin") return res.status(200).json(trip);
            db.get("SELECT user_id FROM passengers WHERE id = ?", [trip.passenger_id], (ownerError, passenger) => {
                if (ownerError) return res.status(500).json({ error: "Database error" });
                if (!passenger || passenger.user_id !== req.user.id) return res.status(403).json({ error: "You cannot access this trip" });
                res.status(200).json(trip);
            });

        }
    );

});


// Create trip
app.post("/api/trips", authenticate, (req, res) => {

    const {
        passenger_id,
        pickup_address,
        destination_address,
        distance
    } = req.body;


    if (
        !pickup_address ||
        !destination_address
    ) {

        return res.status(400).json({
            error: "Required fields are missing"
        });
    }


    if (req.user.role === "admin" && passenger_id !== undefined && typeof passenger_id !== "number") {

        return res.status(400).json({
            error: "Passenger ID must be a number"
        });
    }


    if (
        distance !== undefined &&
        (
            typeof distance !== "number" ||
            distance <= 0
        )
    ) {

        return res.status(400).json({
            error: "Distance must be a positive number"
        });
    }


    const createForPassenger = (passenger_id) => db.get(
        "SELECT * FROM passengers WHERE id = ?",
        [passenger_id],
        (err, passenger) => {

            if (err) {

                return res.status(500).json({
                    error: "Database error"
                });
            }


            if (!passenger) {

                return res.status(404).json({
                    error: "Passenger not found"
                });
            }


            let price = null;


            if (distance !== undefined) {
                price = distance * 150;
            }


            const sql = `
                INSERT INTO trips
                (
                    passenger_id,
                    pickup_address,
                    destination_address,
                    distance,
                    price,
                    status
                )

                VALUES (?, ?, ?, ?, ?, ?)
            `;


            db.run(
                sql,
                [
                    passenger_id,
                    pickup_address,
                    destination_address,
                    distance || null,
                    price,
                    "waiting"
                ],

                function(err) {

                    if (err) {

                        return res.status(500).json({
                            error: "Could not create trip"
                        });
                    }


                    res.status(201).json({

                        message: "Trip created",

                        trip: {
                            id: this.lastID,
                            passenger_id: passenger_id,
                            driver_id: null,
                            pickup_address: pickup_address,
                            destination_address: destination_address,
                            distance: distance || null,
                            price: price,
                            status: "waiting"
                        }

                    });

                }
            );

        }
    );

    if (req.user.role === "admin" && passenger_id !== undefined) return createForPassenger(passenger_id);
    getPassengerId(req.user, (passengerError, ownPassengerId) => {
        if (passengerError) return res.status(500).json({ error: "Database error" });
        if (!ownPassengerId) return res.status(404).json({ error: "Passenger profile not found" });
        createForPassenger(ownPassengerId);
    });

});


// Update trip
app.put("/api/trips/:id", authenticate, adminOnly, (req, res) => {

    const id = Number(req.params.id);


    const {
        driver_id,
        pickup_address,
        destination_address,
        distance,
        status
    } = req.body;


    const allowedStatuses = [
        "waiting",
        "accepted",
        "in_progress",
        "completed",
        "cancelled"
    ];


    db.get(
        "SELECT * FROM trips WHERE id = ?",
        [id],
        (err, trip) => {

            if (err) {

                return res.status(500).json({
                    error: "Database error"
                });
            }


            if (!trip) {

                return res.status(404).json({
                    error: "Trip not found"
                });
            }

            if (
                status &&
                !allowedStatuses.includes(status)
            ) {

                return res.status(400).json({
                    error: "Invalid trip status"
                });
            }


            if (
                driver_id !== undefined &&
                driver_id !== null &&
                typeof driver_id !== "number"
            ) {

                return res.status(400).json({
                    error: "Driver ID must be a number"
                });
            }


            if (
                distance !== undefined &&
                (
                    typeof distance !== "number" ||
                    distance < 0
                )
            ) {

                return res.status(400).json({
                    error: "Distance must be a positive number"
                });
            }


            const updateTrip = () => {

                const newDriverId =
                    driver_id !== undefined
                        ? driver_id
                        : trip.driver_id;


                const newPickup =
                    pickup_address ||
                    trip.pickup_address;


                const newDestination =
                    destination_address ||
                    trip.destination_address;


                const newDistance =
                    distance !== undefined
                        ? distance
                        : trip.distance;


                let newPrice = trip.price;


                if (newDistance !== null) {
                    newPrice = newDistance * 150;
                }


                const newStatus =
                    status ||
                    trip.status;


                const sql = `
                    UPDATE trips

                    SET
                        driver_id = ?,
                        pickup_address = ?,
                        destination_address = ?,
                        distance = ?,
                        price = ?,
                        status = ?

                    WHERE id = ?
                `;


                db.run(
                    sql,
                    [
                        newDriverId,
                        newPickup,
                        newDestination,
                        newDistance,
                        newPrice,
                        newStatus,
                        id
                    ],

                    function(err) {

                        if (err) {

                            return res.status(500).json({
                                error: "Could not update trip"
                            });
                        }


                        res.status(200).json({

                            message: "Trip updated",

                            trip: {
                                id: id,
                                passenger_id: trip.passenger_id,
                                driver_id: newDriverId,
                                pickup_address: newPickup,
                                destination_address: newDestination,
                                distance: newDistance,
                                price: newPrice,
                                status: newStatus
                            }

                        });

                    }
                );

            };


            if (
                driver_id !== undefined &&
                driver_id !== null
            ) {

                db.get(
                    "SELECT * FROM drivers WHERE id = ?",
                    [driver_id],
                    (err, driver) => {

                        if (err) {

                            return res.status(500).json({
                                error: "Database error"
                            });
                        }


                        if (!driver) {

                            return res.status(404).json({
                                error: "Driver not found"
                            });
                        }


                        updateTrip();

                    }
                );

            }
            else {

                updateTrip();

            }

        }
    );

});

app.get("/api/weather", async (req, res) => {
    const city = String(req.query.city || "").trim();
    if (!city) return res.status(400).json({ error: "The city query parameter is required" });

    try {
        const geoUrl = new URL("https://geocoding-api.open-meteo.com/v1/search");
        geoUrl.search = new URLSearchParams({ name: city, count: "1", language: "en", format: "json" });
        const geoResponse = await fetch(geoUrl, { signal: AbortSignal.timeout(8000) });
        if (!geoResponse.ok) throw new Error("Geocoding service returned an error");
        const geoData = await geoResponse.json();
        const place = geoData.results && geoData.results[0];
        if (!place) return res.status(404).json({ error: `City not found: ${city}` });

        const weatherUrl = new URL("https://api.open-meteo.com/v1/forecast");
        weatherUrl.search = new URLSearchParams({
            latitude: String(place.latitude),
            longitude: String(place.longitude),
            current: "temperature_2m,wind_speed_10m,weather_code",
            temperature_unit: "celsius",
            wind_speed_unit: "kmh"
        });
        const weatherResponse = await fetch(weatherUrl, { signal: AbortSignal.timeout(8000) });
        if (!weatherResponse.ok) throw new Error("Weather service returned an error");
        const weatherData = await weatherResponse.json();
        if (!weatherData.current) throw new Error("Weather service returned incomplete data");

        res.status(200).json({
            city: place.name,
            temperature: weatherData.current.temperature_2m,
            windSpeed: weatherData.current.wind_speed_10m,
            weatherCode: weatherData.current.weather_code
        });
    } catch (error) {
        console.error("Weather service request failed:", error.message);
        res.status(502).json({ error: "Weather service is temporarily unavailable" });
    }
});


// Delete trip
app.delete("/api/trips/:id", authenticate, adminOnly, (req, res) => {

    const id = Number(req.params.id);


    db.run(
        "DELETE FROM trips WHERE id = ?",
        [id],

        function(err) {

            if (err) {

                return res.status(500).json({
                    error: "Database error"
                });
            }


            if (this.changes === 0) {

                return res.status(404).json({
                    error: "Trip not found"
                });
            }


            res.status(200).json({
                message: "Trip deleted"
            });

        }
    );

});


// Get payments
app.get("/api/payments", authenticate, (req, res) => {

    const sql = req.user.role === "admin"
        ? "SELECT payments.* FROM payments"
        : `SELECT payments.* FROM payments
           JOIN trips ON payments.trip_id = trips.id
           JOIN passengers ON trips.passenger_id = passengers.id
           WHERE passengers.user_id = ?`;

    db.all(
        sql,
        req.user.role === "admin" ? [] : [req.user.id],
        (err, rows) => {

            if (err) {

                return res.status(500).json({
                    error: "Database error"
                });
            }


            res.status(200).json(rows);

        }
    );

});


// Create payment
app.post("/api/payments", authenticate, (req, res) => {

    const {
        trip_id,
        amount,
        method
    } = req.body;


    if (
        trip_id === undefined ||
        amount === undefined ||
        !method
    ) {

        return res.status(400).json({
            error: "trip_id, amount and method are required"
        });
    }


    if (
        typeof trip_id !== "number" ||
        typeof amount !== "number"
    ) {

        return res.status(400).json({
            error: "trip_id and amount must be numbers"
        });
    }


    if (amount <= 0) {

        return res.status(400).json({
            error: "Amount must be greater than zero"
        });
    }


    const allowedMethods = [
        "cash",
        "card"
    ];


    if (!allowedMethods.includes(method)) {

        return res.status(400).json({
            error: "Payment method must be cash or card"
        });
    }


    const tripSql = req.user.role === "admin"
        ? "SELECT * FROM trips WHERE id = ?"
        : `SELECT trips.* FROM trips
           JOIN passengers ON trips.passenger_id = passengers.id
           WHERE trips.id = ? AND passengers.user_id = ?`;
    const tripParams = req.user.role === "admin" ? [trip_id] : [trip_id, req.user.id];
    db.get(
        tripSql,
        tripParams,
        (err, trip) => {

            if (err) {

                return res.status(500).json({
                    error: "Database error"
                });
            }


            if (!trip) {

                return res.status(404).json({
                    error: "Trip not found"
                });
            }

            if (Math.abs(amount - trip.price) > 0.01) {
                return res.status(400).json({ error: "Payment amount must match the trip price" });
            }


            const sql = `
                INSERT INTO payments
                (
                    trip_id,
                    amount,
                    method,
                    status
                )

                VALUES (?, ?, ?, ?)
            `;


            db.run(
                sql,
                [
                    trip_id,
                    amount,
                    method,
                    "paid"
                ],

                function(err) {

                    if (err) {

                        if (err.code && err.code.startsWith("SQLITE_CONSTRAINT")) {

                            return res.status(409).json({
                                error: "Payment for this trip already exists"
                            });
                        }


                        return res.status(500).json({
                            error: "Could not create payment"
                        });
                    }


                    res.status(201).json({

                        message: "Payment registered",

                        payment: {
                            id: this.lastID,
                            trip_id: trip_id,
                            amount: amount,
                            method: method,
                            status: "paid"
                        }

                    });

                }
            );

        }
    );

});


// 404
app.use((req, res) => {

    res.status(404).json({
        error: "Endpoint not found"
    });

});


// Error handler
app.use((err, req, res, next) => {

    console.log(err);

    res.status(500).json({
        error: "Internal server error"
    });

});


// Start server
async function prepareAdminAccount(callback) {
    const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || "";
    if (!email || !password) return callback();

    db.get("SELECT id FROM users WHERE email = ?", [email], async (err, user) => {
        if (err) return callback(err);
        if (user) {
            return db.run("UPDATE users SET role = 'admin' WHERE id = ?", [user.id], callback);
        }
        try {
            const hash = await bcrypt.hash(password, 10);
            db.run(
                "INSERT INTO users (name, email, password, role) VALUES ('Administrator', ?, ?, 'admin')",
                [email, hash],
                callback
            );
        } catch (hashError) {
            callback(hashError);
        }
    });
}

db.ready.then(() => {
    prepareAdminAccount((err) => {
        if (err) console.error("Admin account setup failed:", err.message);
        app.listen(PORT, () => {
            console.log(`Server is running on port ${PORT}`);
        });
    });
});
