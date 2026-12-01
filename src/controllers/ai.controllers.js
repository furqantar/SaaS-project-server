import { askCopilot } from "../services/aiCopilot.services.js";
import Company from "../models/company.models.js";

// =======================
// CHAT WITH AI COPILOT (Postman/App se)
// =======================
// POST /api/ai/chat   body: { message: "aaj ki sale kitni hui?" }
export const chatWithCopilot = async (req, res) => {
    try {
        const { message } = req.body;

        if (!message) {
            return res.status(400).json({ success: false, message: "Message is required" });
        }

        if (!req.user || !req.user.company) {
            return res.status(400).json({ success: false, message: "Please create a company first" });
        }

        const company = await Company.findById(req.user.company).select("bot_name");
        const reply = await askCopilot(message, req.user.company, company?.bot_name);

        return res.status(200).json({
            success: true,
            reply
        });

    } catch (error) {
        console.error("Copilot Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};