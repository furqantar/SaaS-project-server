import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    renewSubscription,
    getMySubscriptionStatus,
    getSubscriptionHistory,
    requestRenewal,
    cancelRenewalRequest
} from "../controllers/subscription.controllers.js";

const router = express.Router();

// Company Owner / manager apna status dekhe
router.get("/me", protect, checkRole("owner", "manager"), getMySubscriptionStatus);

// Owner renew / upgrade ki darkhwast de ya cancel kare
router.post("/request", protect, checkRole("owner"), requestRenewal);
router.delete("/request", protect, checkRole("owner"), cancelRenewalRequest);

// Super Admin recharge process kare
router.patch("/:companyId/renew", protect, checkRole("super-admin"), renewSubscription);

// Super Admin history dekhe
router.get("/:companyId/history", protect, checkRole("super-admin", "platform-owner"), getSubscriptionHistory);

export default router;