import Notification from "../models/notification.models.js";
import User from "../models/user.models.js";

// Notification bhejne mein koi error aaye to asal kaam (request/company) fail nahi hona chahiye —
// is liye yahan errors sirf log hote hain, throw nahi hote.

export const notifyUsers = async (userIds, { type = "general", title, message, link }) => {
    try {
        const ids = [...new Set(userIds.filter(Boolean).map(String))];
        if (!ids.length) return;

        await Notification.insertMany(ids.map((recipient) => ({ recipient, type, title, message, link })));
    } catch (error) {
        console.error("Notification send failed:", error.message);
    }
};

// Kisi role ke SAARE users ko, jaise notifyRole("super-admin", {...})
export const notifyRole = async (roles, payload) => {
    try {
        const list = Array.isArray(roles) ? roles : [roles];
        const users = await User.find({ role: { $in: list } }).select("_id").lean();
        await notifyUsers(
            users.map((u) => u._id),
            payload
        );
    } catch (error) {
        console.error("Notification send failed:", error.message);
    }
};