import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    sendInvite,
    acceptInvite
} from "../controllers/team.controllers.js";
import {
    getTeam,
    removeTeamMember,
    cancelInvite
} from "../controllers/teamMembers.controllers.js";

const router = express.Router();

// Apni company ki team + pending invites
router.get("/", protect, checkRole("owner", "manager"), getTeam);

// Sirf owner/manager hi kisi ko invite kar sakte hain
router.post("/invite", protect, checkRole("owner", "manager"), sendInvite);

// Ye public route hai — naya banda login nahi hai abhi, isliye "protect" nahi lagega
router.post("/accept-invite", acceptInvite);

// Pending invite cancel (ye "/:userId" se PEHLE hona zaroori hai)
router.delete("/invites/:inviteId", protect, checkRole("owner", "manager"), cancelInvite);

// Team member nikaalna — sirf owner
router.delete("/:userId", protect, checkRole("owner"), removeTeamMember);

export default router;