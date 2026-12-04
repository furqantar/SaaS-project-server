import mongoose from "mongoose";
import Invite from "../models/invite.models.js";
import User from "../models/user.models.js";

const TEAM_ROLES = ["owner", "manager", "cashier", "helper", "floor-helper"];

const noCompany = (res) =>
    res.status(400).json({
        success: false,
        message: "You are not linked to any company yet"
    });

// =======================
// 1. APNI TEAM DEKHO (owner / manager)
// =======================
// GET /api/team
// Sirf apni company ke members aur pending invites — kisi aur company ka data kabhi nahi
export const getTeam = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const now = new Date();

        const [members, invites] = await Promise.all([
            User.find({ company: req.user.company })
                .select("name email phone role whatsapp_id createdAt")
                .sort({ createdAt: 1 })
                .lean(),
            Invite.find({ company: req.user.company, status: "pending", expiresAt: { $gt: now } })
                .select("email role expiresAt createdAt invitedBy")
                .populate("invitedBy", "name")
                .sort({ createdAt: -1 })
                .lean()
        ]);

        // Owner pehle, phir baaki roles ki tarteeb se
        members.sort((a, b) => TEAM_ROLES.indexOf(a.role) - TEAM_ROLES.indexOf(b.role));

        const byRole = Object.fromEntries(TEAM_ROLES.map((r) => [r, 0]));
        for (const m of members) byRole[m.role] = (byRole[m.role] || 0) + 1;

        return res.status(200).json({
            success: true,
            count: members.length,
            by_role: byRole,
            // whatsapp_id khud nahi bhejte — sirf ye ke link hai ya nahi
            members: members.map(({ whatsapp_id, ...m }) => ({
                ...m,
                whatsapp_linked: Boolean(whatsapp_id),
                is_me: String(m._id) === String(req.user._id)
            })),
            pending_invites: invites
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// 2. TEAM MEMBER NIKAALO (sirf owner)
// =======================
// DELETE /api/team/:userId
export const removeTeamMember = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const { userId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid user id"
            });
        }

        if (String(userId) === String(req.user._id)) {
            return res.status(400).json({
                success: false,
                message: "You cannot remove yourself"
            });
        }

        // Company ka filter zaroori hai — owner sirf apni company ka member nikaal sake
        const member = await User.findOne({ _id: userId, company: req.user.company });

        if (!member) {
            return res.status(404).json({
                success: false,
                message: "Team member not found"
            });
        }

        if (member.role === "owner") {
            return res.status(400).json({
                success: false,
                message: "The company owner cannot be removed"
            });
        }

        await member.deleteOne();

        return res.status(200).json({
            success: true,
            message: `${member.name} has been removed from your team`
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// 3. PENDING INVITE CANCEL KARO (owner / manager)
// =======================
// DELETE /api/team/invites/:inviteId
export const cancelInvite = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const { inviteId } = req.params;

        if (!mongoose.Types.ObjectId.isValid(inviteId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid invite id"
            });
        }

        const invite = await Invite.findOneAndDelete({
            _id: inviteId,
            company: req.user.company,
            status: "pending"
        });

        if (!invite) {
            return res.status(404).json({
                success: false,
                message: "Pending invite not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: `Invite to ${invite.email} has been cancelled`
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};