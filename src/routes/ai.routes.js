import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import { chatWithCopilot } from "../controllers/ai.controllers.js";

const router = express.Router();

// Sirf owner/manager ko sensitive business data (sales, revenue) tak access ho
router.post("/chat", protect, checkRole("owner", "manager"), chatWithCopilot);

export default router;