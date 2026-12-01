import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import Invite from "../models/invite.models.js";
import User from "../models/user.models.js";

// =======================
// SEND INVITE  (owner/manager only)
// =======================
// POST /api/team/invite
// body: { email, role }   role = "manager" | "cashier" | "helper" | "floor-helper"
export const sendInvite = async (req, res) => {
    try {
        const { email, role } = req.body;

        if (!email || !role) {
            return res.status(400).json({
                success: false,
                message: "Email and role are required"
            });
        }

        const validRoles = ["manager", "cashier", "helper", "floor-helper"];
        if (!validRoles.includes(role)) {
            return res.status(400).json({
                success: false,
                message: "Role must be one of: manager, cashier, helper, floor-helper"
            });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid email address"
            });
        }

        const normalizedEmail = email.toLowerCase().trim();

        // Agar already koi user isi email se company me hai
        const existingUser = await User.findOne({
            email: normalizedEmail,
            company: req.user.company
        });
        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "This user is already part of your company"
            });
        }

        // Agar pehle se pending invite hai to purana expire kar do
        await Invite.updateMany(
            { email: normalizedEmail, company: req.user.company, status: "pending" },
            { status: "expired" }
        );

        const token = Invite.generateToken();

        const invite = await Invite.create({
            email: normalizedEmail,
            role,
            company: req.user.company,
            invitedBy: req.user.id,
            token,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 din valid
        });

        // TODO: yahan email/WhatsApp bhejna hai invite link ke sath
        // link example: `${process.env.CLIENT_URL}/accept-invite?token=${token}`

        res.status(201).json({
            success: true,
            message: "Invite sent successfully",
            invite: {
                email: invite.email,
                role: invite.role,
                token: invite.token, // abhi ke liye response me bhej rahe (dev/testing ke liye)
                expiresAt: invite.expiresAt
            }
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: "Something went wrong",
            error: error.message
        });
    }
};


// =======================
// ACCEPT INVITE  (public — koi bhi is link se account activate karega)
// =======================
// POST /api/team/accept-invite
// body: { token, name, password, phone }
export const acceptInvite = async (req, res) => {
    try {
        const { token, name, password, phone } = req.body;

        if (!token || !name || !password || !phone) {
            return res.status(400).json({
                success: false,
                message: "Token, name, password and phone are required"
            });
        }

        const invite = await Invite.findOne({ token, status: "pending" });

        if (!invite) {
            return res.status(400).json({
                success: false,
                message: "Invalid or already used invite link"
            });
        }

        if (invite.expiresAt < new Date()) {
            invite.status = "expired";
            await invite.save();
            return res.status(400).json({
                success: false,
                message: "This invite link has expired"
            });
        }

        if (name.trim().length < 2) {
            return res.status(400).json({
                success: false,
                message: "Name must be at least 2 characters"
            });
        }

        const phoneRegex = /^03\d{9}$/;
        if (!phoneRegex.test(phone.trim())) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid Pakistani phone number"
            });
        }

        if (password.length < 6) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 6 characters"
            });
        }

        // Email se already koi global account to nahi bana hua
        const existingUser = await User.findOne({ email: invite.email });
        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "An account with this email already exists"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        // Role aur company TOKEN se aa rahe hain — user khud select nahi kar sakta
        const user = await User.create({
            name: name.trim(),
            email: invite.email,
            password: hashedPassword,
            phone: phone.trim(),
            role: invite.role,
            company: invite.company
        });

        invite.status = "accepted";
        await invite.save();

        // Account activate hote hi seedha login kar do
        const jwtToken = jwt.sign(
            { id: user._id, company: user.company },
            process.env.JWT_KEY,
            { expiresIn: "7d" }
        );

        res.cookie("token", jwtToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            maxAge: 7 * 24 * 60 * 60 * 1000
        });

        res.status(201).json({
            success: true,
            message: "Account activated successfully",
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                company: user.company
            }
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: "Something went wrong",
            error: error.message
        });
    }
};