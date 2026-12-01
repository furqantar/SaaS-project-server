import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    getDashboardSummary,
    getDashboardAlerts
} from "../controllers/dashboard.controllers.js";

const router = express.Router();

// Dashboard ka data sirf company owner/manager dekh sakte hain
router.get("/summary", protect, checkRole("owner", "manager"), getDashboardSummary);
router.get("/alerts", protect, checkRole("owner", "manager"), getDashboardAlerts);

export default router;