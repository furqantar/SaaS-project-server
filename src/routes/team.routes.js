import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    sendInvite,
    acceptInvite
} from "../controllers/team.controllers.js";

const router = express.Router();

// Sirf owner/manager hi kisi ko invite kar sakte hain
router.post("/invite", protect, checkRole("owner", "manager"), sendInvite);

// Ye public route hai — naya banda login nahi hai abhi, isliye "protect" nahi lagega
router.post("/accept-invite", acceptInvite);

export default router;