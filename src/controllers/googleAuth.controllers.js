import crypto from "crypto";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import User from "../models/user.models.js";

const client = new OAuth2Client();

// =======================
// GOOGLE SE LOGIN / SIGNUP
// =======================
// POST /api/auth/google   body: { credential }  (Google button se aaya hua ID token)
// - Account pehle se hai (isi email ka) → seedha login
// - Nahi hai → naya "owner" account ban ke login
export const googleAuth = async (req, res) => {
    try {
        const { credential } = req.body;

        if (!process.env.GOOGLE_CLIENT_ID) {
            return res.status(503).json({ success: false, message: "Google login abhi set nahi hai (GOOGLE_CLIENT_ID missing)" });
        }
        if (!credential || typeof credential !== "string") {
            return res.status(400).json({ success: false, message: "Google se token nahi aaya" });
        }

        // Token Google se verify karo — koi jaali token se login na kar sake
        let payload;
        try {
            const ticket = await client.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID });
            payload = ticket.getPayload();
        } catch {
            return res.status(401).json({ success: false, message: "Google login verify nahi hua, dobara try karein" });
        }

        if (!payload?.email || !payload.email_verified) {
            return res.status(401).json({ success: false, message: "Google account ka email verified nahi hai" });
        }

        const email = payload.email.toLowerCase();
        const googleId = payload.sub;

        let user = await User.findOne({ $or: [{ googleId }, { email }] });
        let isNew = false;

        if (user) {
            if (user.isActive === false) {
                return res.status(403).json({ success: false, message: "Aap ka account band hai. Owner ya admin se rabta karein." });
            }
            // Pehle email/password se bana tha — Google ab is se jod do
            if (!user.googleId) {
                user.googleId = googleId;
                await user.save();
            }
        } else {
            // Naya banda — owner account (company baad mein request se banegi)
            user = await User.create({
                name: (payload.name || email.split("@")[0]).slice(0, 60),
                email,
                googleId,
                // Random password — Google wala banda password se login nahi karta
                password: await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 10),
                role: "owner"
            });
            isNew = true;
        }

        const token = jwt.sign({ id: user._id, company: user.company }, process.env.JWT_KEY, { expiresIn: "7d" });

        res.cookie("token", token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            maxAge: 7 * 24 * 60 * 60 * 1000
        });

        return res.status(isNew ? 201 : 200).json({
            success: true,
            message: isNew ? "Google se account ban gaya" : "Login successful",
            is_new: isNew,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                company: user.company
            }
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};