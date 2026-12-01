import {
    connectCompanyWhatsApp,
    isCompanyConnected,
    sendWhatsAppMessage
} from "../services/whatsapp.service.js";
import { askCopilot } from "../services/aiCopilot.services.js";
import User from "../models/user.models.js";
import Company from "../models/company.models.js";

// =======================
// CONNECT MY COMPANY'S WHATSAPP
// =======================
// POST /api/whatsapp/connect
// Isko call karte hi terminal mein is company ke liye QR code print hoga.
// NOTE: Abhi terminal mein QR dikhta hai (dev ke liye) — production mein
// isi QR data ko frontend pe image ke tor pe dikhana hoga.
export const connectMyWhatsApp = async (req, res) => {
    try {
        const companyId = req.user.company.toString();

        if (isCompanyConnected(companyId)) {
            return res.status(200).json({
                success: true,
                message: "WhatsApp is already connected for your company"
            });
        }

        const company = await Company.findById(companyId).select("bot_name");
        const botName = company?.bot_name || "AI Copilot";

        // Message handler — har company ka apna isolated logic
        connectCompanyWhatsApp(companyId, async (companyId, from, text, matchId) => {
            try {
                console.log(`[Company ${companyId}] message from ${from} (match: ${matchId}): ${text}`);

                const user = await User.findOne({
                    whatsapp_id: matchId,
                    company: companyId
                });

                if (!user) {
                    await sendWhatsAppMessage(
                        companyId,
                        from,
                        "Aapka number is company ke system se linked nahi hai."
                    );
                    return;
                }

                const reply = await askCopilot(text, companyId, botName);
                await sendWhatsAppMessage(companyId, from, reply);

            } catch (error) {
                console.error("WhatsApp message handling error:", error.message);
                await sendWhatsAppMessage(companyId, from, "Maaf kijiye, kuch masla ho gaya.");
            }
        }, botName);

        return res.status(200).json({
            success: true,
            message: `Connecting... QR code terminal mein print ho raha hai, apni company ke WhatsApp se scan karein. Bot ka naam "${botName}" set ho jayega.`
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// UPDATE BOT NAME (WhatsApp pe kya naam dikhega)
// =======================
// PATCH /api/whatsapp/bot-name
export const updateBotName = async (req, res) => {
    try {
        const { bot_name } = req.body;

        if (!bot_name || !bot_name.trim()) {
            return res.status(400).json({
                success: false,
                message: "bot_name is required"
            });
        }

        const company = await Company.findByIdAndUpdate(
            req.user.company,
            { bot_name: bot_name.trim() },
            { returnDocument: "after" }
        );

        return res.status(200).json({
            success: true,
            message: "Bot name updated. Naya naam agli baar WhatsApp connect karne par apply hoga.",
            bot_name: company.bot_name
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// CHECK CONNECTION STATUS
// =======================
export const getWhatsAppStatus = async (req, res) => {
    try {
        const companyId = req.user.company.toString();
        const connected = isCompanyConnected(companyId);

        return res.status(200).json({
            success: true,
            connected
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};