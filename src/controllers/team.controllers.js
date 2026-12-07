import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import Invite from "../models/invite.models.js";
import User from "../models/user.models.js";
import Company from "../models/company.models.js";
import SubscriptionPlan from "../models/subscriptionPlan.models.js";

export const STAFF_ROLES = ["manager", "cashier", "helper", "floor-helper"];
const MANAGER_CAN_INVITE = ["cashier", "helper", "floor-helper"]; // manager doosra manager nahi bana sakta
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVITE_DAYS = 7;

// Invite link ka base — .env ka CLIENT_URL (pehla), warna request ka origin
export const clientBase = (req) => {
    const env = (process.env.CLIENT_URL || "").split(",")[0].trim();
    return (env || req.get("origin") || "http://localhost:3000").replace(/\/$/, "");
};

export const inviteLink = (req, token) => `${clientBase(req)}/join?token=${token}`;

// Plan ke hisaab se kitne log ho sakte hain (owner samet). Plan na ho to 5.
export const teamLimit = async (companyId) => {
    const company = await Company.findById(companyId).select("plan");
    const plan = company?.plan ? await SubscriptionPlan.findById(company.plan).select("max_users plan_name") : null;
    const [members, pending] = await Promise.all([
        User.countDocuments({ company: companyId, isActive: { $ne: false } }),
        Invite.countDocuments({ company: companyId, status: "pending", expiresAt: { $gt: new Date() } })
    ]);
    const max = plan?.max_users || 5;
    return { max, members, pending, used: members + pending, plan_name: plan?.plan_name || null };
};

// =======================
// SEND INVITE  (owner/manager)
// =======================
// POST /api/team/invite
// body: { email, role }   role = "manager" | "cashier" | "helper" | "floor-helper"
export const sendInvite = async (req, res) => {
    try {
        if (!req.user.company) {
            return res.status(400).json({ success: false, message: "Please create a company first" });
        }

        const email = String(req.body.email || "").toLowerCase().trim();
        const { role } = req.body;

        if (!email || !role) {
            return res.status(400).json({ success: false, message: "Email aur role dono zaroori hain" });
        }
        if (!EMAIL_RE.test(email)) {
            return res.status(400).json({ success: false, message: "Email sahi nahi hai" });
        }

        const allowed = req.user.role === "owner" ? STAFF_ROLES : MANAGER_CAN_INVITE;
        if (!allowed.includes(role)) {
            return res.status(403).json({
                success: false,
                message: req.user.role === "owner" ? "Role sahi nahi hai" : "Manager sirf cashier, helper ya floor helper bula sakta hai"
            });
        }

        // Yeh email pehle se kisi account pe hai? (kisi bhi company mein)
        const existingUser = await User.findOne({ email }).select("company");
        if (existingUser) {
            return res.status(409).json({
                success: false,
                message:
                    String(existingUser.company) === String(req.user.company)
                        ? "Yeh banda pehle se aap ki team mein hai"
                        : "Is email se pehle hi ek account bana hua hai. Koi aur email use karein."
            });
        }

        // Purana pending invite isi email ka ho to woh hata ke naya banao
        await Invite.updateMany({ email, company: req.user.company, status: "pending" }, { status: "expired" });

        const limit = await teamLimit(req.user.company);
        if (limit.used >= limit.max) {
            return res.status(403).json({
                success: false,
                message: `Aap ke plan mein ${limit.max} log ho sakte hain (owner samet). Plan upgrade karein ya kisi pending invite ko cancel karein.`
            });
        }

        const token = Invite.generateToken();

        const invite = await Invite.create({
            email,
            role,
            company: req.user.company,
            invitedBy: req.user._id,
            token,
            expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000)
        });

        return res.status(201).json({
            success: true,
            message: "Invite ban gaya. Link copy karke bhej dein.",
            invite: {
                _id: invite._id,
                email: invite.email,
                role: invite.role,
                expiresAt: invite.expiresAt,
                link: inviteLink(req, token)
            }
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// =======================
// INVITE INFO (public) — join page pe dikhane ke liye
// =======================
// GET /api/team/invite-info?token=...
export const getInviteInfo = async (req, res) => {
    try {
        const token = String(req.query.token || "");
        if (!/^[a-f0-9]{64}$/.test(token)) {
            return res.status(400).json({ success: false, message: "Invite link sahi nahi hai" });
        }

        const invite = await Invite.findOne({ token }).populate("company", "company_name business_name").populate("invitedBy", "name");

        if (!invite || invite.status === "accepted") {
            return res.status(404).json({ success: false, message: "Yeh invite link istemal ho chuka hai ya sahi nahi" });
        }
        if (invite.status === "expired" || invite.expiresAt < new Date()) {
            return res.status(410).json({ success: false, message: "Yeh invite link expire ho chuka hai. Owner se naya link mangwayein." });
        }

        return res.status(200).json({
            success: true,
            invite: {
                email: invite.email,
                role: invite.role,
                company_name: invite.company?.company_name || "",
                invited_by: invite.invitedBy?.name || "",
                expiresAt: invite.expiresAt
            }
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// =======================
// ACCEPT INVITE  (public)
// =======================
// POST /api/team/accept-invite
// body: { token, name, password, phone }
export const acceptInvite = async (req, res) => {
    try {
        const { token, name, password, phone } = req.body;

        if (!token || !name || !password || !phone) {
            return res.status(400).json({ success: false, message: "Naam, phone aur password zaroori hain" });
        }

        const cleanName = String(name).trim();
        const cleanPhone = String(phone).replace(/[\s-]/g, "");

        if (cleanName.length < 2) {
            return res.status(400).json({ success: false, message: "Naam kam se kam 2 huroof ka ho" });
        }
        if (!/^03\d{9}$/.test(cleanPhone)) {
            return res.status(400).json({ success: false, message: "Sahi mobile number likhein (masalan 03001234567)" });
        }
        if (String(password).length < 6) {
            return res.status(400).json({ success: false, message: "Password kam se kam 6 characters ka ho" });
        }

        // Atomic: ek invite sirf ek dafa use ho (do dafa click se do account na banein)
        const invite = await Invite.findOneAndUpdate(
            { token: String(token), status: "pending", expiresAt: { $gt: new Date() } },
            { status: "accepted" },
            { new: true }
        );

        if (!invite) {
            return res.status(400).json({ success: false, message: "Invite link istemal ho chuka hai ya expire ho gaya" });
        }

        const existingUser = await User.findOne({ email: invite.email });
        if (existingUser) {
            return res.status(409).json({ success: false, message: "Is email se pehle hi account bana hua hai. Login karein." });
        }

        let user;
        try {
            user = await User.create({
                name: cleanName,
                email: invite.email,
                password: await bcrypt.hash(String(password), 10),
                phone: cleanPhone,
                role: invite.role,
                company: invite.company
            });
        } catch (err) {
            // Account na bane to invite wapis pending kar do
            await Invite.updateOne({ _id: invite._id }, { status: "pending" });
            throw err;
        }

        const jwtToken = jwt.sign({ id: user._id, company: user.company }, process.env.JWT_KEY, { expiresIn: "7d" });

        res.cookie("token", jwtToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            maxAge: 7 * 24 * 60 * 60 * 1000
        });

        return res.status(201).json({
            success: true,
            message: "Account ban gaya",
            user: { id: user._id, name: user.name, email: user.email, role: user.role, company: user.company }
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};