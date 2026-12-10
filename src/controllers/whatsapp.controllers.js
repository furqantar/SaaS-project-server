import mongoose from "mongoose";
import {
    connectCompanyWhatsApp,
    disconnectCompanyWhatsApp,
    getCompanyStatus,
    registerMessageHandler,
    restoreWhatsAppSessions,
    sendTyping,
    sendWhatsAppMessage,
    sendWhatsAppFile,
    updateLiveBotName
} from "../services/whatsapp.service.js";
import { runCopilot } from "../services/aiCopilot.services.js";
import User from "../models/user.models.js";
import Company from "../models/company.models.js";
import { getCompanyFeatures } from "../utils/planFeatures.js";
import {
    buildMenu,
    buildDayReport,
    buildSummary,
    buildUdhaarList,
    buildLowStock,
    buildRegulars,
    buildStaffReport
} from "../services/waReports.services.js";
import { makeReportFile } from "../services/reportDocs.services.js";

// =======================
// WhatsApp pe aane wale messages ka jawab (AI Copilot)
// =======================

const ALLOWED_ROLES = ["owner", "manager"];
const MEMORY_MS = 30 * 60 * 1000; // 30 minute tak pichli baat yaad
const MAX_MEMORY = 8;
const LIMIT_PER_MINUTE = 10;

const memory = new Map(); // `${companyId}:${phone}` -> { at, history: [] }
const hits = new Map(); // phone -> [timestamps]

// =======================
// Fori commands — AI ke baghair, hamesha tez (number ya lafz dono chalte hain)
// =======================
const normalize = (t) =>
    t
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .replace(/\s+/g, " ")
        .trim();

const COMMANDS = [
    { words: ["hi", "hello", "help", "menu", "salam", "assalam o alaikum", "assalamualaikum", "aoa", "start", "0"], run: null },
    { words: ["1", "report", "aaj ki report", "aj ki report", "today", "aaj"], run: (id) => buildDayReport(id, "today") },
    { words: ["2", "kal", "kal ki report", "yesterday"], run: (id) => buildDayReport(id, "yesterday") },
    { words: ["3", "summary", "khulasa", "dukaan", "dukan", "overview"], run: (id) => buildSummary(id) },
    { words: ["4", "udhaar", "udhar", "udwar", "udhaar list", "udhar list", "khata", "credit"], run: (id) => buildUdhaarList(id) },
    { words: ["5", "low stock", "lowstock", "stock", "mangwana", "kya mangwana hai", "stock alert"], run: (id) => buildLowStock(id) },
    { words: ["6", "regular", "regulars", "regular customers", "daily customers", "roz ke customers"], run: (id) => buildRegulars(id) },
    { words: ["7", "staff", "staff report", "cashier", "cashier report"], run: (id) => buildStaffReport(id, "today") },
    // File wali commands (PDF / image)
    { words: ["8", "pdf", "aaj ki pdf", "report pdf", "pdf aaj"], file: { report: "sales", format: "pdf", period: "today" } },
    { words: ["pdf kal", "kal ki pdf"], file: { report: "sales", format: "pdf", period: "yesterday" } },
    { words: ["pdf hafta", "pdf week", "hafte ki pdf"], file: { report: "sales", format: "pdf", period: "week" } },
    { words: ["pdf mahina", "pdf month", "mahine ki pdf"], file: { report: "sales", format: "pdf", period: "month" } },
    { words: ["9", "chart", "graph", "sale chart", "hafte ka chart"], file: { report: "sales", format: "image", period: "week" } },
    { words: ["chart mahina", "mahine ka chart", "chart month"], file: { report: "sales", format: "image", period: "month" } }
];

// Report file bana ke bhejo (image ya PDF)
const sendReportFile = async (companyId, from, options) => {
    await sendTyping(companyId, from);
    const result = await makeReportFile(companyId, options);
    if (result.error) {
        await sendWhatsAppMessage(companyId, from, result.error);
        return;
    }
    const ok = await sendWhatsAppFile(companyId, from, result.file);
    if (!ok) await sendWhatsAppMessage(companyId, from, "Maaf kijiye, file nahi bheji ja saki. Dobara try karein.");
};

const findCommand = (text) => {
    const t = normalize(text);
    return COMMANDS.find((c) => c.words.includes(t));
};

const limited = (phone) => {
    const now = Date.now();
    const list = (hits.get(phone) || []).filter((t) => now - t < 60_000);
    list.push(now);
    hits.set(phone, list);
    return list.length > LIMIT_PER_MINUTE;
};

// WhatsApp mein **bold** nahi, *bold* chalta hai
const toWhatsApp = (text) => text.replace(/\*\*(.+?)\*\*/g, "*$1*").replace(/^#{1,4}\s+/gm, "");

registerMessageHandler(async ({ companyId, from, text, phone }) => {
    if (!phone) return;

    // Plan mein WhatsApp nahi (downgrade ho gaya) to jawab nahi dena
    const features = await getCompanyFeatures(companyId);
    if (!features.whatsapp) {
        const key = `locked:${companyId}:${phone}`;
        if (!memory.has(key)) {
            memory.set(key, { at: Date.now(), history: [] });
            await sendWhatsAppMessage(companyId, from, "Is dukaan ke plan mein WhatsApp Copilot band hai.");
        }
        return;
    }

    const user = await User.findOne({
        whatsapp_id: `${phone}@s.whatsapp.net`,
        company: companyId
    }).select("name role isActive");

    // Anjaan number — sirf ek dafa bata do (spam na ho)
    if (!user) {
        const key = `unknown:${companyId}:${phone}`;
        if (!memory.has(key)) {
            memory.set(key, { at: Date.now(), history: [] });
            await sendWhatsAppMessage(companyId, from, "Aap ka number is dukaan ke system se linked nahi hai. Owner se rabta karein.");
        }
        return;
    }

    if (user.isActive === false || !ALLOWED_ROLES.includes(user.role)) {
        await sendWhatsAppMessage(companyId, from, "Maaf kijiye, AI Copilot sirf owner aur manager ke liye hai.");
        return;
    }

    if (limited(phone)) {
        await sendWhatsAppMessage(companyId, from, "Thora ruk jayein, ek minute mein bohat zyada sawal ho gaye 🙏");
        return;
    }

    const company = await Company.findById(companyId).select("bot_name company_name");
    const bot = company?.bot_name || "AI Copilot";
    const key = `${companyId}:${phone}`;
    const lower = text.toLowerCase();

    // Menu ya fori report (AI ke baghair)
    const command = findCommand(text);
    if (command) {
        try {
            if (command.file) {
                await sendReportFile(companyId, from, command.file);
            } else {
                const reply = command.run ? await command.run(companyId) : buildMenu(bot, user.name);
                await sendWhatsAppMessage(companyId, from, reply);
            }
        } catch (err) {
            console.error("WhatsApp report error:", err.message);
            await sendWhatsAppMessage(companyId, from, "Maaf kijiye, report nahi ban saki. Thori der baad try karein.");
        }
        return;
    }
    if (lower === "reset") {
        memory.delete(key);
        await sendWhatsAppMessage(companyId, from, "Theek hai, nayi baat shuru karte hain ✅");
        return;
    }

    const mem = memory.get(key);
    const history = mem && Date.now() - mem.at < MEMORY_MS ? mem.history : [];

    await sendTyping(companyId, from);

    try {
        const { reply, files = [] } = await runCopilot(text, companyId, {
            botName: bot,
            companyName: company?.company_name,
            userName: user.name,
            history,
            allowFiles: true // WhatsApp pe AI image/PDF bhi bana sakta hai
        });

        memory.set(key, {
            at: Date.now(),
            history: [...history, { role: "user", content: text }, { role: "assistant", content: reply }].slice(-MAX_MEMORY)
        });

        await sendWhatsAppMessage(companyId, from, toWhatsApp(reply));
        for (const file of files) {
            const ok = await sendWhatsAppFile(companyId, from, file);
            if (!ok) await sendWhatsAppMessage(companyId, from, `"${file.fileName}" nahi bheji ja saki, dobara try karein.`);
        }
    } catch (err) {
        console.error("WhatsApp AI error:", err.message);
        await sendWhatsAppMessage(
            companyId,
            from,
            "Maaf kijiye, AI abhi masroof hai 🙏\nTab tak yeh fori reports dekh lein: *1* aaj ki report, *3* khulasa, *4* udhaar, *5* low stock. *menu* se poori list."
        );
    }
});

// Purani memory saaf karte raho
setInterval(() => {
    const now = Date.now();
    for (const [k, v] of memory) if (now - v.at > MEMORY_MS) memory.delete(k);
    for (const [k, v] of hits) if (!v.some((t) => now - t < 60_000)) hits.delete(k);
}, 10 * 60 * 1000).unref();

// =======================
// SERVER START pe purane sessions wapis jodo (server.js se call hota hai)
// =======================
export const restoreWhatsApp = () =>
    restoreWhatsAppSessions({
        isAllowed: async (companyId) =>
            mongoose.isValidObjectId(companyId) && !!(await Company.exists({ _id: companyId })) && (await getCompanyFeatures(companyId)).whatsapp,
        getBotName: async (companyId) => (await Company.findById(companyId).select("bot_name"))?.bot_name
    });

// =======================
// STATUS (QR, connected number, linked log)
// =======================
// GET /api/whatsapp/status
export const getWhatsAppStatus = async (req, res) => {
    try {
        if (!req.user.company) return res.status(400).json({ success: false, message: "Please create a company first" });

        const companyId = String(req.user.company);

        const [company, linked] = await Promise.all([
            Company.findById(companyId).select("bot_name"),
            User.find({ company: companyId, whatsapp_id: { $exists: true, $ne: null } }).select("name role whatsapp_id isActive")
        ]);

        const me = req.user.whatsapp_id ? req.user.whatsapp_id.split("@")[0] : null;

        return res.status(200).json({
            success: true,
            ...getCompanyStatus(companyId),
            bot_name: company?.bot_name || "AI Copilot",
            my_number: me,
            linked_users: linked.map((u) => ({
                name: u.name,
                role: u.role,
                number: u.whatsapp_id.split("@")[0],
                can_use_ai: ALLOWED_ROLES.includes(u.role) && u.isActive !== false
            }))
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// =======================
// CONNECT (QR banao)
// =======================
// POST /api/whatsapp/connect
export const connectMyWhatsApp = async (req, res) => {
    try {
        if (!req.user.company) return res.status(400).json({ success: false, message: "Please create a company first" });

        const companyId = String(req.user.company);
        const company = await Company.findById(companyId).select("bot_name");

        await connectCompanyWhatsApp(companyId, { botName: company?.bot_name || "AI Copilot" });

        // QR banne mein ek do second lagte hain — client /status se le lega
        return res.status(200).json({
            success: true,
            message: "Connect ho raha hai, QR thori der mein aa jayega",
            ...getCompanyStatus(companyId)
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// =======================
// DISCONNECT (logout)
// =======================
// POST /api/whatsapp/disconnect
export const disconnectMyWhatsApp = async (req, res) => {
    try {
        if (!req.user.company) return res.status(400).json({ success: false, message: "Please create a company first" });

        await disconnectCompanyWhatsApp(String(req.user.company));

        return res.status(200).json({ success: true, message: "WhatsApp disconnect ho gaya" });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// =======================
// UPDATE BOT NAME
// =======================
// PATCH /api/whatsapp/bot-name
export const updateBotName = async (req, res) => {
    try {
        const bot_name = typeof req.body.bot_name === "string" ? req.body.bot_name.trim() : "";

        if (!bot_name) return res.status(400).json({ success: false, message: "Bot ka naam likhein" });
        if (bot_name.length > 25) return res.status(400).json({ success: false, message: "Naam 25 characters se chhota rakhein" });

        const company = await Company.findByIdAndUpdate(req.user.company, { bot_name }, { new: true }).select("bot_name");
        const live = await updateLiveBotName(String(req.user.company), bot_name);

        return res.status(200).json({
            success: true,
            message: live ? "Naam badal gaya, WhatsApp pe bhi lag gaya" : "Naam badal gaya",
            bot_name: company?.bot_name
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};