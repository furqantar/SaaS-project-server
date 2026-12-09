import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    createPlan,
    getPlans,
    updatePlan,
    deletePlan
} from "../controllers/subscriptionPlan.controllers.js";

const router = express.Router();

// Plans dekhna sab logged-in users allow karte hain (company request karte waqt list chahiye hogi)
router.get("/", protect, getPlans);

// Sirf platform-owner aur super-admin plans manage kar sakein
router.post("/create", protect, checkRole("platform-owner", "super-admin"), createPlan);
router.put("/:id", protect, checkRole("platform-owner", "super-admin"), updatePlan);
router.delete("/:id", protect, checkRole("platform-owner", "super-admin"), deletePlan);

export default router;