import { runCopilot } from "../services/aiCopilot.services.js";
import Company from "../models/company.models.js";

// Ek user ek minute mein zyada se zyada itne sawal (AI ka kharcha qaboo mein rahe)
const LIMIT_PER_MINUTE = 15;
const hits = new Map(); // userId -> [timestamps]

const rateLimited = (userId) => {
    const now = Date.now();
    const list = (hits.get(userId) || []).filter((t) => now - t < 60_000);
    if (list.length >= LIMIT_PER_MINUTE) {
        hits.set(userId, list);
        return true;
    }
    list.push(now);
    hits.set(userId, list);
    return false;
};

// =======================
// CHAT WITH AI COPILOT
// =======================
// POST /api/ai/chat
// body: { message: "aaj ki sale kitni hui?", history: [{ role: "user"|"assistant", content: "..." }] }
export const chatWithCopilot = async (req, res) => {
    try {
        const message = typeof req.body.message === "string" ? req.body.message.trim() : "";

        if (!message) {
            return res.status(400).json({ success: false, message: "Sawal likhein" });
        }
        if (message.length > 1000) {
            return res.status(400).json({ success: false, message: "Sawal 1000 characters se chhota rakhein" });
        }
        if (!req.user?.company) {
            return res.status(400).json({ success: false, message: "Please create a company first" });
        }
        if (rateLimited(String(req.user._id))) {
            return res.status(429).json({ success: false, message: "Thora ruk jayein, ek minute mein bohat zyada sawal ho gaye" });
        }

        const company = await Company.findById(req.user.company).select("bot_name company_name");

        const { reply, tools_used } = await runCopilot(message, req.user.company, {
            botName: company?.bot_name,
            companyName: company?.company_name,
            userName: req.user.name,
            history: req.body.history
        });

        return res.status(200).json({
            success: true,
            reply,
            tools_used,
            bot_name: company?.bot_name || "AI Copilot"
        });
    } catch (error) {
        console.error("Copilot Error:", error.message);
        const status = error.status === 503 ? 503 : error.status === 429 ? 429 : 500;
        const message =
            status === 503
                ? error.message
                : status === 429
                ? "AI service abhi masroof hai, thori der baad try karein"
                : "AI se jawab nahi aa saka, dobara try karein";
        return res.status(status).json({ success: false, message });
    }
};