import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import { requireFeature } from "../middleware/feature.middleware.js";
import { chatWithCopilot } from "../controllers/ai.controllers.js";

const router = express.Router();

// Sirf owner/manager, aur sirf un companies ke liye jin ke plan mein AI Copilot hai
router.post("/chat", protect, checkRole("owner", "manager"), requireFeature("ai"), chatWithCopilot);

export default router;