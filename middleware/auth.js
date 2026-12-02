const jwt = require("jsonwebtoken");

const cookieName = "taxi_token";

function readToken(req) {
    const authorization = req.get("authorization") || "";

    if (authorization.startsWith("Bearer ")) {
        return authorization.slice(7);
    }

    const cookies = (req.headers.cookie || "").split(";");
    const tokenCookie = cookies.find((item) => item.trim().startsWith(`${cookieName}=`));
    return tokenCookie ? decodeURIComponent(tokenCookie.trim().slice(cookieName.length + 1)) : null;
}

function verifyRequest(req) {
    const token = readToken(req);
    if (!token) return null;

    try {
        return jwt.verify(token, process.env.JWT_SECRET || "local-development-secret-change-me");
    } catch (error) {
        return null;
    }
}

function optionalAuth(req, res, next) {
    req.user = verifyRequest(req);
    res.locals.user = req.user;
    next();
}

function authenticate(req, res, next) {
    req.user = verifyRequest(req);

    if (!req.user) {
        if (req.path.startsWith("/api/")) {
            return res.status(401).json({ error: "Authentication required" });
        }
        return res.status(401).render("message", {
            title: "Sign in required",
            message: "Please log in to continue.",
            link: "/login",
            linkText: "Log in"
        });
    }

    res.locals.user = req.user;
    next();
}

function adminOnly(req, res, next) {
    if (!req.user || req.user.role !== "admin") {
        if (req.path.startsWith("/api/")) {
            return res.status(403).json({ error: "Administrator access required" });
        }
        return res.status(403).render("message", {
            title: "Access denied",
            message: "This page is available to administrators only.",
            link: "/",
            linkText: "Return home"
        });
    }

    next();
}

module.exports = { authenticate, optionalAuth, adminOnly, cookieName };
