import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import { connectMyWhatsApp, getWhatsAppStatus, updateBotName } from "../controllers/whatsapp.controllers.js";

const router = express.Router();

// Sirf owner apni company ka WhatsApp connect kar sake
router.post("/connect", protect, checkRole("owner"), connectMyWhatsApp);
router.get("/status", protect, checkRole("owner"), getWhatsAppStatus);
router.patch("/bot-name", protect, checkRole("owner"), updateBotName);

export default router;