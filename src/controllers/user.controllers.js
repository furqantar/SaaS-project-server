import User from "../models/user.models.js";

// =======================
// LINK WHATSAPP NUMBER
// =======================
// PATCH /api/users/link-whatsapp
// body: { phone: "03001234567" }  — apna WhatsApp wala number (jis se message karoge)
export const linkWhatsApp = async (req, res) => {
    try {
        const { phone } = req.body;

        if (!phone) {
            return res.status(400).json({
                success: false,
                message: "Phone number is required"
            });
        }

        // Pakistani number ko WhatsApp ID format mein convert karo
        // "03001234567" -> "923001234567@s.whatsapp.net"
        const cleaned = phone.trim().replace(/^0/, "92");
        const whatsapp_id = `${cleaned}@s.whatsapp.net`;

        const existing = await User.findOne({ whatsapp_id, _id: { $ne: req.user.id } });
        if (existing) {
            return res.status(409).json({
                success: false,
                message: "This WhatsApp number is already linked to another account"
            });
        }

        const user = await User.findByIdAndUpdate(
            req.user.id,
            { whatsapp_id },
            { new: true }
        ).select("-password");

        return res.status(200).json({
            success: true,
            message: "WhatsApp number linked successfully",
            user
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};