import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import { sendInvite, acceptInvite, getInviteInfo } from "../controllers/team.controllers.js";
import {
    getTeam,
    changeMemberRole,
    setMemberAccess,
    resetMemberPassword,
    removeTeamMember,
    cancelInvite
} from "../controllers/teamMembers.controllers.js";

const router = express.Router();

// ===== Public (naya banda abhi login nahi) =====
router.get("/invite-info", getInviteInfo);
router.post("/accept-invite", acceptInvite);

// ===== Owner / manager =====
router.get("/", protect, checkRole("owner", "manager"), getTeam);
router.post("/invite", protect, checkRole("owner", "manager"), sendInvite);

// Pending invite cancel ("/:userId" se PEHLE hona zaroori hai)
router.delete("/invites/:inviteId", protect, checkRole("owner", "manager"), cancelInvite);

// ===== Sirf owner =====
router.patch("/:userId/role", protect, checkRole("owner"), changeMemberRole);
router.patch("/:userId/access", protect, checkRole("owner"), setMemberAccess);
router.patch("/:userId/password", protect, checkRole("owner"), resetMemberPassword);
router.delete("/:userId", protect, checkRole("owner"), removeTeamMember);

export default router;