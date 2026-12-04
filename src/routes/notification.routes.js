import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
    getMyNotifications,
    markNotificationRead,
    markAllNotificationsRead
} from "../controllers/notification.controllers.js";

const router = express.Router();

// Har logged-in user sirf apni notifications dekhta hai
router.get("/", protect, getMyNotifications);
router.patch("/read-all", protect, markAllNotificationsRead);
router.patch("/:id/read", protect, markNotificationRead);

export default router;