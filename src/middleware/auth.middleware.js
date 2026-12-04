import jwt from "jsonwebtoken";
import User from "../models/user.models.js";
import Company from "../models/company.models.js";

const GRACE_PERIOD_DAYS = 2; // plan expire hone ke baad itne din tak warning ke sath login chalega

export const protect = async (req, res, next) => {
    try {
        const token = req.cookies.token;

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Please login first"
            });
        }

        const decoded = jwt.verify(token, process.env.JWT_KEY);

        const foundUser = await User.findById(decoded.id).select("-password");

        if (!foundUser) {
            return res.status(401).json({
                success: false,
                message: "User not found"
            });
        }

        // Platform Owner ne access band kar diya ho to login ke baad bhi agli request pe hi rok do
        if (foundUser.isActive === false) {
            return res.status(403).json({
                success: false,
                message: "Your account access has been disabled. Please contact the Platform Owner."
            });
        }

        req.user = foundUser;

        // platform-owner aur super-admin kisi company se linked nahi hote —
        // unke liye subscription check karne ki zaroorat nahi
        const platformRoles = ["platform-owner", "super-admin"];

        if (!platformRoles.includes(foundUser.role) && foundUser.company) {
            const company = await Company.findById(foundUser.company).select("plan_expiry");

            if (company && company.plan_expiry) {
                const now = new Date();
                const graceEndsAt = new Date(
                    company.plan_expiry.getTime() + GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000
                );

                if (now > graceEndsAt) {
                    // Grace period bhi khatam — account lock, recharge zaroori
                    return res.status(403).json({
                        success: false,
                        expired: true,
                        message: "Aapka subscription expire ho chuka hai. Access dobara chalu karne ke liye recharge karwayein.",
                        plan_expiry: company.plan_expiry
                    });
                }

                if (now > company.plan_expiry) {
                    // Grace period chal raha hai — access do, lekin response mein warning bhi bhej do
                    const daysLeft = Math.ceil((graceEndsAt - now) / (24 * 60 * 60 * 1000));
                    const originalJson = res.json.bind(res);

                    res.json = (body) => {
                        if (body && typeof body === "object") {
                            body.subscription_warning = `Aapka plan ${company.plan_expiry.toDateString()} ko expire ho chuka hai. ${daysLeft} din baad account lock ho jayega — jald recharge karwayein.`;
                        }
                        return originalJson(body);
                    };
                }
            }
        }

        next();

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired token"
        });
    }
};