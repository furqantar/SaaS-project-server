// middleware/role.middleware.js
//
// Usage: router.get("/route", protect, checkRole("owner","manager"), handler)
// `protect` middleware pehle chalna zaroori hai (req.user set karta hai)

export const checkRole = (...allowedRoles) => {
    return (req, res, next) => {
        if (!req.user || !req.user.role) {
            return res.status(401).json({
                success: false,
                message: "Not authenticated"
            });
        }

        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: "You don't have permission to perform this action"
            });
        }

        next();
    };
};