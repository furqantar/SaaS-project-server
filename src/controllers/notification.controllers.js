import mongoose from "mongoose";
import Notification from "../models/notification.models.js";

// GET /api/notifications?limit=20
export const getMyNotifications = async (req, res) => {
    try {
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));

        const [notifications, unread] = await Promise.all([
            Notification.find({ recipient: req.user._id }).sort({ createdAt: -1 }).limit(limit).lean(),
            Notification.countDocuments({ recipient: req.user._id, read: false })
        ]);

        return res.status(200).json({ success: true, unread_count: unread, notifications });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// PATCH /api/notifications/:id/read
export const markNotificationRead = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid notification id" });
        }

        // recipient ka filter — koi doosre ki notification read mark na kar sake
        const notification = await Notification.findOneAndUpdate(
            { _id: req.params.id, recipient: req.user._id },
            { read: true },
            { new: true }
        );

        if (!notification) {
            return res.status(404).json({ success: false, message: "Notification not found" });
        }

        return res.status(200).json({ success: true, notification });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// PATCH /api/notifications/read-all
export const markAllNotificationsRead = async (req, res) => {
    try {
        const result = await Notification.updateMany({ recipient: req.user._id, read: false }, { read: true });
        return res.status(200).json({ success: true, updated: result.modifiedCount });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};