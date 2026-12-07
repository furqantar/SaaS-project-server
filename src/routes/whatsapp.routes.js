import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    connectMyWhatsApp,
    disconnectMyWhatsApp,
    getWhatsAppStatus,
    updateBotName
} from "../controllers/whatsapp.controllers.js";

const router = express.Router();

// Status owner aur manager dono dekh sakte hain (manager ko apna number link karna hota hai)
router.get("/status", protect, checkRole("owner", "manager"), getWhatsAppStatus);

// Connect / disconnect / naam — sirf owner
router.post("/connect", protect, checkRole("owner"), connectMyWhatsApp);
router.post("/disconnect", protect, checkRole("owner"), disconnectMyWhatsApp);
router.patch("/bot-name", protect, checkRole("owner"), updateBotName);

export default router;