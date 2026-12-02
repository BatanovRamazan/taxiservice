const sqlite3 = require("sqlite3").verbose();
const path = require("path");
const fs = require("fs");

const dbPath = path.resolve(__dirname, process.env.DATABASE_PATH || "taxi.db");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new sqlite3.Database(dbPath, (err) => {

    if (err) {
        console.log("Database error:", err.message);
    }
    else {
        console.log("Connected to SQLite database");
    }

});


db.serialize(() => {

    db.run("PRAGMA foreign_keys = ON");


    // Passengers
    db.run(`
        CREATE TABLE IF NOT EXISTS passengers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT NOT NULL UNIQUE,
            email TEXT UNIQUE,
            rating REAL DEFAULT 5,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);


    // Drivers
    db.run(`
        CREATE TABLE IF NOT EXISTS drivers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT NOT NULL UNIQUE,
            license_number TEXT NOT NULL UNIQUE,
            status TEXT DEFAULT 'available',
            rating REAL DEFAULT 5,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);


    // Cars
    db.run(`
        CREATE TABLE IF NOT EXISTS cars (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            driver_id INTEGER NOT NULL UNIQUE,
            brand TEXT NOT NULL,
            model TEXT NOT NULL,
            plate_number TEXT NOT NULL UNIQUE,
            color TEXT,
            year INTEGER,
            seats INTEGER DEFAULT 4,

            FOREIGN KEY (driver_id)
            REFERENCES drivers(id)
            ON DELETE CASCADE
        )
    `);


    // Trips
    db.run(`
        CREATE TABLE IF NOT EXISTS trips (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            passenger_id INTEGER NOT NULL,
            driver_id INTEGER,
            pickup_address TEXT NOT NULL,
            destination_address TEXT NOT NULL,
            distance REAL,
            price REAL,
            status TEXT DEFAULT 'waiting',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

            FOREIGN KEY (passenger_id)
            REFERENCES passengers(id),

            FOREIGN KEY (driver_id)
            REFERENCES drivers(id)
        )
    `);


    // Payments
    db.run(`
        CREATE TABLE IF NOT EXISTS payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            trip_id INTEGER NOT NULL UNIQUE,
            amount REAL NOT NULL,
            method TEXT NOT NULL,
            status TEXT DEFAULT 'paid',
            paid_at DATETIME DEFAULT CURRENT_TIMESTAMP,

            FOREIGN KEY (trip_id)
            REFERENCES trips(id)
            ON DELETE CASCADE
        )
    `);

    db.run(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'customer'
                CHECK (role IN ('customer', 'admin'))
        )
    `);


    // Test passengers
    db.run(`
        INSERT OR IGNORE INTO passengers
        (name, phone, email, rating)

        VALUES
        ('Ramazan', '+77011111111', 'ramazan@gmail.com', 5)
    `);


    db.run(`
        INSERT OR IGNORE INTO passengers
        (name, phone, email, rating)

        VALUES
        ('Ali', '+77022222222', 'ali@gmail.com', 4.8)
    `);


    // Test drivers
    db.run(`
        INSERT OR IGNORE INTO drivers
        (name, phone, license_number, status, rating)

        VALUES
        ('Dias', '+77033333333', 'DRV001', 'available', 4.9)
    `);


    db.run(`
        INSERT OR IGNORE INTO drivers
        (name, phone, license_number, status, rating)

        VALUES
        ('Arman', '+77044444444', 'DRV002', 'available', 4.7)
    `);


    // Test cars
    db.run(`
        INSERT OR IGNORE INTO cars
        (
            driver_id,
            brand,
            model,
            plate_number,
            color,
            year,
            seats
        )

        SELECT
            id,
            'Toyota',
            'Camry',
            '777ABC02',
            'Black',
            2022,
            4

        FROM drivers

        WHERE license_number = 'DRV001'
    `);


    db.run(`
        INSERT OR IGNORE INTO cars
        (
            driver_id,
            brand,
            model,
            plate_number,
            color,
            year,
            seats
        )

        SELECT
            id,
            'Hyundai',
            'Elantra',
            '123XYZ02',
            'White',
            2021,
            4

        FROM drivers

        WHERE license_number = 'DRV002'
    `);

});

db.ready = new Promise((resolve) => {
    db.all("PRAGMA table_info(passengers)", [], (err, columns) => {
        if (err) {
            console.error("Could not check passenger schema:", err.message);
            return resolve();
        }

        const finish = () => db.run(`
            CREATE UNIQUE INDEX IF NOT EXISTS passengers_user_id_unique
            ON passengers(user_id)
        `, (indexError) => {
            if (indexError) console.error("Could not create passenger user index:", indexError.message);
            resolve();
        });

        if (columns.some((column) => column.name === "user_id")) return finish();
        db.run("ALTER TABLE passengers ADD COLUMN user_id INTEGER", (alterError) => {
            if (alterError) {
                console.error("Could not add passenger user link:", alterError.message);
                return resolve();
            }
            finish();
        });
    });
});


module.exports = db;
