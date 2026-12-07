import crypto from "crypto";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import Invite from "../models/invite.models.js";
import User from "../models/user.models.js";
import Sale from "../models/sale.models.js";
import Purchase from "../models/purchase.models.js";
import { STAFF_ROLES, inviteLink, teamLimit } from "./team.controllers.js";

const TEAM_ROLES = ["owner", "manager", "cashier", "helper", "floor-helper"];

const noCompany = (res) =>
    res.status(400).json({
        success: false,
        message: "You are not linked to any company yet"
    });

// Apni company ka member dhoondo (owner kabhi nahi badalta)
const findMember = async (req, res) => {
    const { userId } = req.params;
    if (!mongoose.isValidObjectId(userId)) {
        res.status(400).json({ success: false, message: "Invalid user id" });
        return null;
    }
    if (String(userId) === String(req.user._id)) {
        res.status(400).json({ success: false, message: "Apne aap pe yeh kaam nahi kar sakte" });
        return null;
    }
    const member = await User.findOne({ _id: userId, company: req.user.company });
    if (!member) {
        res.status(404).json({ success: false, message: "Team member nahi mila" });
        return null;
    }
    if (member.role === "owner") {
        res.status(400).json({ success: false, message: "Owner ko badla nahi ja sakta" });
        return null;
    }
    return member;
};

// =======================
// 1. APNI TEAM DEKHO (owner / manager)
// =======================
// GET /api/team
export const getTeam = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const now = new Date();
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const companyId = new mongoose.Types.ObjectId(req.user.company);

        const [members, invites, salesStats, limit] = await Promise.all([
            User.find({ company: companyId }).select("name email phone role isActive whatsapp_id createdAt").sort({ createdAt: 1 }).lean(),
            Invite.find({ company: companyId, status: "pending", expiresAt: { $gt: now } })
                .select("email role expiresAt createdAt invitedBy token")
                .populate("invitedBy", "name")
                .sort({ createdAt: -1 })
                .lean(),
            Sale.aggregate([
                { $match: { company: companyId, status: "completed", createdAt: { $gte: monthStart } } },
                { $group: { _id: "$soldBy", bills: { $sum: 1 }, revenue: { $sum: "$final_amount" } } }
            ]),
            teamLimit(req.user.company)
        ]);

        const statMap = new Map(salesStats.map((s) => [String(s._id), s]));

        members.sort((a, b) => TEAM_ROLES.indexOf(a.role) - TEAM_ROLES.indexOf(b.role));

        const byRole = Object.fromEntries(TEAM_ROLES.map((r) => [r, 0]));
        for (const m of members) if (m.isActive !== false) byRole[m.role] = (byRole[m.role] || 0) + 1;

        return res.status(200).json({
            success: true,
            count: members.length,
            by_role: byRole,
            limit,
            members: members.map(({ whatsapp_id, ...m }) => ({
                ...m,
                isActive: m.isActive !== false,
                whatsapp_linked: Boolean(whatsapp_id),
                is_me: String(m._id) === String(req.user._id),
                month_bills: statMap.get(String(m._id))?.bills || 0,
                month_sales: statMap.get(String(m._id))?.revenue || 0
            })),
            pending_invites: invites.map(({ token, ...inv }) => ({ ...inv, link: inviteLink(req, token) }))
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// =======================
// 2. ROLE BADLO (sirf owner)
// =======================
// PATCH /api/team/:userId/role   body: { role }
export const changeMemberRole = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);
        const { role } = req.body;
        if (!STAFF_ROLES.includes(role)) {
            return res.status(400).json({ success: false, message: "Role sahi nahi hai" });
        }

        const member = await findMember(req, res);
        if (!member) return;

        member.role = role;
        await member.save();

        return res.status(200).json({ success: true, message: `${member.name} ab ${role} hai` });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// =======================
// 3. ACCESS BAND / CHALU (sirf owner)
// =======================
// PATCH /api/team/:userId/access   body: { isActive: true|false }
export const setMemberAccess = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);
        if (typeof req.body.isActive !== "boolean") {
            return res.status(400).json({ success: false, message: "isActive true ya false hona chahiye" });
        }

        const member = await findMember(req, res);
        if (!member) return;

        if (req.body.isActive && member.isActive === false) {
            const limit = await teamLimit(req.user.company);
            if (limit.used >= limit.max) {
                return res.status(403).json({ success: false, message: `Plan mein sirf ${limit.max} log ho sakte hain` });
            }
        }

        member.isActive = req.body.isActive;
        await member.save();

        return res.status(200).json({
            success: true,
            message: req.body.isActive ? `${member.name} ka access chalu ho gaya` : `${member.name} ka access band ho gaya`
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// =======================
// 4. NAYA PASSWORD (sirf owner) — member bhool jaye to
// =======================
// PATCH /api/team/:userId/password   body: { password } (khali ho to khud banega)
export const resetMemberPassword = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const member = await findMember(req, res);
        if (!member) return;

        let password = typeof req.body.password === "string" ? req.body.password.trim() : "";
        if (!password) password = crypto.randomBytes(6).toString("base64url").slice(0, 8);
        if (password.length < 6) {
            return res.status(400).json({ success: false, message: "Password kam se kam 6 characters ka ho" });
        }

        member.password = await bcrypt.hash(password, 10);
        await member.save();

        return res.status(200).json({
            success: true,
            message: `${member.name} ka naya password ban gaya`,
            password // sirf ek dafa dikhaya jata hai, owner member ko bata de
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// =======================
// 5. TEAM MEMBER NIKAALO (sirf owner)
// =======================
// DELETE /api/team/:userId
// Jis ne bills/purchases banaye hon us ko delete nahi karte (record na toote) — access band karo
export const removeTeamMember = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const member = await findMember(req, res);
        if (!member) return;

        const [sales, purchases] = await Promise.all([
            Sale.exists({ company: req.user.company, soldBy: member._id }),
            Purchase.exists({ company: req.user.company, createdBy: member._id })
        ]);

        if (sales || purchases) {
            return res.status(409).json({
                success: false,
                message: `${member.name} ke naam pe bills ya purchases hain. Record mehfooz rakhne ke liye delete ki bajaye access band karein.`
            });
        }

        await member.deleteOne();

        return res.status(200).json({ success: true, message: `${member.name} team se nikal diya gaya` });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// =======================
// 6. PENDING INVITE CANCEL (owner / manager)
// =======================
// DELETE /api/team/invites/:inviteId
export const cancelInvite = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const { inviteId } = req.params;
        if (!mongoose.isValidObjectId(inviteId)) {
            return res.status(400).json({ success: false, message: "Invalid invite id" });
        }

        const invite = await Invite.findOneAndDelete({ _id: inviteId, company: req.user.company, status: "pending" });

        if (!invite) {
            return res.status(404).json({ success: false, message: "Pending invite nahi mila" });
        }

        return res.status(200).json({ success: true, message: `${invite.email} ka invite cancel ho gaya` });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};