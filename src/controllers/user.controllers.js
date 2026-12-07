import User from "../models/user.models.js";

// =======================
// LINK WHATSAPP NUMBER
// =======================
// PATCH /api/users/link-whatsapp
// body: { phone: "03001234567" }  — apna WhatsApp wala number (jis se message karoge)
export const linkWhatsApp = async (req, res) => {
    try {
        const raw = String(req.body.phone ?? "").replace(/[\s-]/g, "");

        // Khali bheja = number hata do (unlink)
        if (!raw) {
            const user = await User.findByIdAndUpdate(req.user._id, { $unset: { whatsapp_id: 1 } }, { new: true }).select("-password");
            return res.status(200).json({ success: true, message: "WhatsApp number hata diya", user });
        }

        // 03001234567 / +923001234567 / 923001234567 -> 923001234567
        let digits = raw.replace(/^\+/, "");
        if (digits.startsWith("0")) digits = `92${digits.slice(1)}`;

        if (!/^923\d{9}$/.test(digits)) {
            return res.status(400).json({
                success: false,
                message: "Sahi mobile number likhein (masalan 03001234567)"
            });
        }

        const whatsapp_id = `${digits}@s.whatsapp.net`;

        const existing = await User.findOne({ whatsapp_id, _id: { $ne: req.user._id } });
        if (existing) {
            return res.status(409).json({
                success: false,
                message: "Yeh WhatsApp number kisi aur account se linked hai"
            });
        }

        const user = await User.findByIdAndUpdate(req.user._id, { whatsapp_id }, { new: true }).select("-password");

        return res.status(200).json({
            success: true,
            message: "WhatsApp number link ho gaya",
            user
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};