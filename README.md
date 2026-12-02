# Taxi Service

An educational taxi booking application with a browser interface and REST API. Customers can book and pay for trips. Administrators can manage drivers and trips.

## Technologies

- Node.js and Express 5
- SQLite (`sqlite3`)
- Handlebars and plain CSS
- bcrypt password hashing and JSON Web Tokens
- Open-Meteo Geocoding and Weather APIs (no API key required)
- Swagger UI and OpenAPI

## Run locally

From this project directory:

```bash
npm install
```

Copy `.env.example` to `.env`, then set a private `JWT_SECRET`. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` to create or promote an administrator at startup. Registration always creates a customer. Keep `.env` private; it is ignored by Git.

```bash
npm start
```

Open <http://localhost:3000>. Set `PORT` when the hosting platform assigns a port. `DATABASE_PATH` is optional; without it, the app stores SQLite data in `taxi.db` beside the application.

## Browser pages

- `/` — home page
- `/register` and `/login` — customer registration and login
- `/profile` — signed-in user profile
- `/book` — book a taxi
- `/my-trips` — customer's trips
- `/payments` — pay for the customer's trips
- `/admin`, `/trips`, and `/drivers` — administrator pages

Prices are calculated at 150 KZT per kilometre. Each trip can be paid once.

## Authentication and roles

The browser login sets an HTTP-only `taxi_token` cookie. API login returns the same JWT in JSON. API clients send it as:

```http
Authorization: Bearer <JWT>
```

Customers can view their profile and their own trips, passenger record, and payments, and can book and pay for a trip. Administrators can list all records, create drivers, assign drivers, update trip status, and delete trips. A customer calling an admin-only API gets `403 Forbidden`. Missing, invalid, or expired authentication gets `401 Unauthorized`.

## REST API overview

| Method | Endpoint | Description |
|---|---|---|
| POST | `/auth/register` | Create a customer account (201); duplicate email returns 400 |
| POST | `/auth/login` | Log in, set browser cookie, and return JWT (200; invalid login 401) |
| GET | `/api/auth/profile` | Get the authenticated profile |
| GET | `/api/passengers`, `/api/passengers/:id` | Get your own passenger data or all data as admin |
| GET | `/api/drivers` | List drivers |
| POST | `/api/drivers` | Admin: create a driver |
| GET | `/api/cars` | List cars |
| GET | `/api/trips`, `/api/trips/:id` | List or get your own trips; admins can access all trips |
| POST | `/api/trips` | Book a trip for the signed-in customer |
| PUT | `/api/trips/:id` | Admin: update trip details, assign driver, or set status |
| DELETE | `/api/trips/:id` | Admin: delete a trip |
| GET | `/api/trips/:id/xml` | Get an authorized trip as XML |
| GET | `/api/payments` | List your payments; admins can list all |
| POST | `/api/payments` | Pay for your trip; duplicate payment returns 409 |
| GET | `/api/weather?city=Almaty` | Get current weather for a city |

The previous `/api/auth/register` and `/api/auth/login` routes remain available. The API also returns `400 Bad Request` for invalid input, `401 Unauthorized` for invalid authentication, `403 Forbidden` for admin-only routes, `404 Not Found` for missing resources, `409 Conflict` for duplicate resources or payments, and `500 Internal Server Error` for server failures. Weather service failures return `502` with a JSON error.

## Weather integration

`GET /api/weather?city=Almaty` first looks up coordinates using Open-Meteo Geocoding, then retrieves current conditions from Open-Meteo Forecast. The response contains the city name, temperature in Celsius, wind speed in km/h, and weather code. No key is needed. Missing city returns 400, an unknown city returns 404, and upstream failure returns 502 without stopping the server.

## API documentation

Open <http://localhost:3000/api-docs> for interactive Swagger UI. Log in with `POST /auth/login`, copy the `token` value, click **Authorize**, and paste the token into the Bearer field. Swagger adds the `Bearer` prefix when sending protected requests.

The OpenAPI file is `docs/openapi.js`. The Postman collection is `docs/Taxi-Service-SRS2.postman_collection.json`. It uses `{{baseUrl}}` with a default of `http://localhost:3000`, and login scripts save JWTs to collection variables. Set the collection's admin credentials to the values from `.env` before using admin requests.

The XML endpoint is `GET /api/trips/:id/xml`; it requires a valid JWT and only returns a customer's own trip unless the caller is an admin.

## Deployment preparation

Set these environment variables in Render, Railway, or another Node host:

- `PORT` — provided by most hosts
- `JWT_SECRET` — a long random value
- `ADMIN_EMAIL` and `ADMIN_PASSWORD` — optional administrator account setup
- `DATABASE_PATH` — optional path to the SQLite file

Build/start command: `npm install` then `npm start`. Do not commit `.env`, `node_modules`, or real credentials. SQLite is kept for this educational project, but its file needs persistent storage: many hosts use ephemeral filesystems that can lose the database on redeploy or restart. Attach a persistent disk/volume and set `DATABASE_PATH` to a location on it (for example, `/var/data/taxi.db` on a mounted Render disk). The app creates the parent directory when possible. Confirm the selected host's disk and backup settings before deployment.

## Manual checklist

1. Register a customer, log in, view `/profile`, book a trip, and check `/my-trips` and `/payments`.
2. Register the same email twice; the second request should return 400. Try an incorrect password; login should return 401.
3. Use the JWT from login with `GET /api/auth/profile`. Check no token and an invalid token return 401.
4. Try `POST /api/drivers` with a customer JWT (403), then log in as admin and create a driver (201).
5. As admin, update and delete a trip. As a customer, confirm trip and payment lists contain only your resources.
6. Pay for a trip, try to pay again (409), and open `/api/trips/:id/xml` with the owning user's JWT.
7. Try `/api/weather?city=Almaty`, `/api/weather` (400), and an invented city (404).
8. Open `/api-docs`, authorize with a JWT, and try a protected endpoint.
