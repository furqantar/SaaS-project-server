import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    renewSubscription,
    getMySubscriptionStatus,
    getSubscriptionHistory
} from "../controllers/subscription.controllers.js";

const router = express.Router();

// Company Owner apna status dekhe
router.get("/me", protect, checkRole("owner"), getMySubscriptionStatus);

// Super Admin recharge process kare
router.patch("/:companyId/renew", protect, checkRole("super-admin"), renewSubscription);

// Super Admin history dekhe
router.get("/:companyId/history", protect, checkRole("super-admin", "platform-owner"), getSubscriptionHistory);

export default router;