import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import { requireFeature } from "../middleware/feature.middleware.js";
import {
    chatWithCopilot,
    listConversations,
    getConversation,
    updateConversation,
    deleteConversation,
    deleteAllConversations,
    downloadReportFile
} from "../controllers/ai.controllers.js";

const router = express.Router();

// Is router ke har route pe: login, sirf owner/manager, aur plan mein AI Copilot ho
router.use(protect, checkRole("owner", "manager"), requireFeature("ai"));

router.post("/chat", chatWithCopilot);

// AI ki banayi report — image ya PDF (preview + download)
router.get("/report-file", downloadReportFile);

// Chat history (har user ko sirf apni chats)
router.get("/conversations", listConversations);
router.delete("/conversations", deleteAllConversations);
router.get("/conversations/:id", getConversation);
router.patch("/conversations/:id", updateConversation);
router.delete("/conversations/:id", deleteConversation);

export default router;