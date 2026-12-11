import mongoose from "mongoose";
import { runCopilot } from "../services/aiCopilot.services.js";
import Company from "../models/company.models.js";
import AiConversation from "../models/aiConversation.models.js";
import { makeReportFile, REPORT_TYPES } from "../services/reportDocs.services.js";

// Ek user ek minute mein zyada se zyada itne sawal (AI ka kharcha qaboo mein rahe)
const LIMIT_PER_MINUTE = 15;
const hits = new Map(); // userId -> [timestamps]

const MAX_IMAGES = 3;
const MAX_IMAGE_CHARS = 2_800_000; // ~2MB photo (base64)
const IMAGE_RX = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

const MAX_SAVED_MESSAGES = 200; // ek chat mein zyada se zyada itne messages save rahenge
const HISTORY_FOR_AI = 10; // AI ko pichle itne messages yaad dilaye jate hain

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

const toId = (v) => new mongoose.Types.ObjectId(String(v?._id ?? v));

// Sirf apni chats: isi user aur isi company ki
const mine = (req) => ({ user: toId(req.user._id), company: toId(req.user.company) });

const makeTitle = (text) => {
    const t = text.replace(/\s+/g, " ").trim();
    return t.length > 60 ? `${t.slice(0, 57)}...` : t || "Naya chat";
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// =======================
// AI ki banayi files (image/PDF) — file khud save nahi hoti, sirf us ki "recipe".
// Download pe wahi report dobara ban jati hai. Recipe jawab ke aakhir mein chhupi rehti hai:
// "...jawab<!--files:[{...}]-->" (website yeh hissa hata kar card dikhati hai)
// =======================
const FILE_MARK = /\s*<!--files:[\s\S]*?-->\s*$/;
const stripFiles = (text = "") => String(text).replace(FILE_MARK, "");

const pick = (v, max = 60) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

const cleanFileOptions = (o = {}) => {
    const out = {
        report: REPORT_TYPES.includes(o.report) ? o.report : "sales",
        period: pick(o.period, 20),
        from: pick(o.from, 10),
        to: pick(o.to, 10),
        query: pick(o.query)
    };
    Object.keys(out).forEach((k) => out[k] === undefined && delete out[k]);
    return out;
};

const fileMeta = (files = []) =>
    files.map((f) => ({
        fileName: f.fileName,
        kind: f.kind === "image" ? "image" : "document",
        title: f.caption || f.fileName,
        options: cleanFileOptions(f.options)
    }));

const fileHits = new Map(); // userId -> [timestamps] (downloads/previews ke liye alag hadd)
const fileLimited = (userId) => {
    const now = Date.now();
    const list = (fileHits.get(userId) || []).filter((t) => now - t < 60_000);
    list.push(now);
    fileHits.set(userId, list);
    return list.length > 40;
};

// =======================
// CHAT WITH AI COPILOT
// =======================
// POST /api/ai/chat
// body: { message: "aaj ki sale kitni hui?", conversation_id?: "..." }
// conversation_id na ho to nayi chat banti hai. Jawab ke saath conversation_id wapis aata hai.
export const chatWithCopilot = async (req, res) => {
    try {
        // Photos (supplier ka bill, list waghera) — browser chhoti JPEG bana ke bhejta hai
        const rawImages = Array.isArray(req.body.images) ? req.body.images : [];
        if (rawImages.length > MAX_IMAGES) {
            return res.status(400).json({ success: false, message: `Ek dafa mein zyada se zyada ${MAX_IMAGES} photos` });
        }
        const images = rawImages.filter((u) => typeof u === "string" && IMAGE_RX.test(u) && u.length <= MAX_IMAGE_CHARS);
        if (images.length !== rawImages.length) {
            return res.status(400).json({ success: false, message: "Photo theek nahi (sirf JPG/PNG/WebP, 2MB se chhoti)" });
        }

        const typed = typeof req.body.message === "string" ? req.body.message.trim() : "";
        const message = typed || (images.length ? "Is photo ko dekh kar batao, aur system ke data se muqabla karo." : "");

        if (!message) {
            return res.status(400).json({ success: false, message: "Sawal likhein" });
        }
        if (message.length > 1000) {
            return res.status(400).json({ success: false, message: "Sawal 1000 characters se chhota rakhein" });
        }
        if (!req.user?.company) {
            return res.status(400).json({ success: false, message: "Please create a company first" });
        }

        // Purani chat mein sawal hai to pehle check karo ke chat isi user ki hai
        let conversation = null;
        const conversationId = req.body.conversation_id;
        if (conversationId) {
            if (!mongoose.isValidObjectId(conversationId)) {
                return res.status(400).json({ success: false, message: "Ghalat chat ID" });
            }
            conversation = await AiConversation.findOne({ _id: conversationId, ...mine(req) }).select("title messages");
            if (!conversation) {
                return res.status(404).json({ success: false, message: "Yeh chat nahi mili (shayad delete ho gayi)" });
            }
        }

        if (rateLimited(String(req.user._id))) {
            return res.status(429).json({ success: false, message: "Thora ruk jayein, ek minute mein bohat zyada sawal ho gaye" });
        }

        // AI ko pichli baatcheet database se, warna (purane client ke liye) body se
        const history = conversation
            ? conversation.messages.slice(-HISTORY_FOR_AI).map((m) => ({ role: m.role, content: stripFiles(m.content) }))
            : req.body.history;

        const company = await Company.findById(req.user.company).select("bot_name company_name");

        const { reply, tools_used, files: made = [] } = await runCopilot(message, req.user.company, {
            botName: company?.bot_name,
            companyName: company?.company_name,
            userName: req.user.name,
            history,
            images,
            replyLang: req.body.lang === "ur" ? "ur" : undefined,
            allowFiles: true // website pe bhi image/PDF ban sakti hai
        });
        const files = fileMeta(made);
        const savedReply = String(reply).slice(0, 20000) + (files.length ? `\n\n<!--files:${JSON.stringify(files)}-->` : "");

        // Sawal + jawab chat mein save karo. Save fail ho to bhi jawab user ko mil jaye.
        const newMessages = [
            { role: "user", content: images.length ? `${typed}${typed ? "\n\n" : ""}📷 ${images.length} photo bheji` : message, at: new Date() },
            { role: "assistant", content: savedReply, tools_used, at: new Date() }
        ];
        let savedId = conversation?._id || null;
        let title = conversation?.title || makeTitle(typed || "📷 Photo ka sawal");
        try {
            if (conversation) {
                await AiConversation.updateOne(
                    { _id: conversation._id },
                    { $push: { messages: { $each: newMessages, $slice: -MAX_SAVED_MESSAGES } } }
                );
            } else {
                const created = await AiConversation.create({
                    ...mine(req),
                    title,
                    messages: newMessages
                });
                savedId = created._id;
                title = created.title;
            }
        } catch (saveErr) {
            console.error("Copilot chat save error:", saveErr.message);
        }

        return res.status(200).json({
            success: true,
            reply,
            tools_used,
            files,
            bot_name: company?.bot_name || "AI Copilot",
            conversation_id: savedId,
            title
        });
    } catch (error) {
        console.error("Copilot Error:", error.message);
        const status = [400, 503].includes(error.status) ? error.status : error.status === 429 ? 429 : 500;
        const message =
            status === 503 || status === 400
                ? error.message
                : status === 429
                ? "AI service abhi masroof hai, thori der baad try karein"
                : "AI se jawab nahi aa saka, dobara try karein";
        return res.status(status).json({ success: false, message });
    }
};

// =======================
// REPORT FILE (image / PDF) — preview aur download
// =======================
// GET /api/ai/report-file?report=sales&format=pdf&period=week[&from=&to=&query=][&download=1]
export const downloadReportFile = async (req, res) => {
    try {
        if (!req.user?.company) {
            return res.status(400).json({ success: false, message: "Please create a company first" });
        }
        if (!REPORT_TYPES.includes(req.query.report)) {
            return res.status(400).json({ success: false, message: "Ghalat report" });
        }
        if (fileLimited(String(req.user._id))) {
            return res.status(429).json({ success: false, message: "Thora ruk jayein, bohat zyada files maangi gayin" });
        }

        const options = { ...cleanFileOptions(req.query), format: req.query.format === "pdf" ? "pdf" : "image" };
        const result = await makeReportFile(req.user.company, options);
        if (result.error) {
            return res.status(400).json({ success: false, message: result.error });
        }

        const { buffer, fileName, mimetype } = result.file;
        const safeName = fileName.replace(/[^\w.-]/g, "_");
        res.setHeader("Content-Type", mimetype);
        res.setHeader("Content-Disposition", `${req.query.download ? "attachment" : "inline"}; filename="${safeName}"`);
        res.setHeader("Cache-Control", "private, no-store");
        return res.send(buffer);
    } catch (error) {
        console.error("Report file error:", error.message);
        return res.status(500).json({ success: false, message: "File nahi ban saki, dobara try karein" });
    }
};

// =======================
// CHAT HISTORY
// =======================

// GET /api/ai/conversations?search=sale
export const listConversations = async (req, res) => {
    try {
        const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
        const match = mine(req);
        if (search) {
            const rx = new RegExp(escapeRegex(search), "i");
            match.$or = [{ title: rx }, { "messages.content": rx }];
        }

        const conversations = await AiConversation.aggregate([
            { $match: match },
            { $sort: { pinned: -1, updatedAt: -1 } },
            { $limit: 100 },
            {
                $project: {
                    title: 1,
                    pinned: 1,
                    createdAt: 1,
                    updatedAt: 1,
                    message_count: { $size: "$messages" }
                }
            }
        ]);

        return res.status(200).json({ success: true, conversations });
    } catch (error) {
        console.error("List conversations error:", error.message);
        return res.status(500).json({ success: false, message: "Chats load nahi ho sakin" });
    }
};

// GET /api/ai/conversations/:id
export const getConversation = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Ghalat chat ID" });
        }
        const conversation = await AiConversation.findOne({ _id: req.params.id, ...mine(req) })
            .select("title pinned messages createdAt updatedAt")
            .lean();
        if (!conversation) {
            return res.status(404).json({ success: false, message: "Yeh chat nahi mili" });
        }
        return res.status(200).json({ success: true, conversation });
    } catch (error) {
        console.error("Get conversation error:", error.message);
        return res.status(500).json({ success: false, message: "Chat load nahi ho saki" });
    }
};

// PATCH /api/ai/conversations/:id   body: { title?: "...", pinned?: true|false }
export const updateConversation = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Ghalat chat ID" });
        }

        const update = {};
        if (req.body.title !== undefined) {
            const title = String(req.body.title).replace(/\s+/g, " ").trim();
            if (!title) return res.status(400).json({ success: false, message: "Naam khali nahi ho sakta" });
            if (title.length > 80) return res.status(400).json({ success: false, message: "Naam 80 characters se chhota rakhein" });
            update.title = title;
        }
        if (req.body.pinned !== undefined) {
            update.pinned = !!req.body.pinned;
        }
        if (!Object.keys(update).length) {
            return res.status(400).json({ success: false, message: "Kuch badalne ko nahi diya" });
        }

        // timestamps: false — naam badalne ya pin karne se chat list mein upar na aaye
        const conversation = await AiConversation.findOneAndUpdate(
            { _id: req.params.id, ...mine(req) },
            { $set: update },
            { returnDocument: "after", timestamps: false, projection: { title: 1, pinned: 1, updatedAt: 1 } }
        ).lean();

        if (!conversation) {
            return res.status(404).json({ success: false, message: "Yeh chat nahi mili" });
        }
        return res.status(200).json({ success: true, conversation });
    } catch (error) {
        console.error("Update conversation error:", error.message);
        return res.status(500).json({ success: false, message: "Chat update nahi ho saki" });
    }
};

// DELETE /api/ai/conversations/:id
export const deleteConversation = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Ghalat chat ID" });
        }
        const result = await AiConversation.deleteOne({ _id: req.params.id, ...mine(req) });
        if (!result.deletedCount) {
            return res.status(404).json({ success: false, message: "Yeh chat nahi mili" });
        }
        return res.status(200).json({ success: true, message: "Chat delete ho gayi" });
    } catch (error) {
        console.error("Delete conversation error:", error.message);
        return res.status(500).json({ success: false, message: "Chat delete nahi ho saki" });
    }
};

// DELETE /api/ai/conversations   (apni saari chats)
export const deleteAllConversations = async (req, res) => {
    try {
        const result = await AiConversation.deleteMany(mine(req));
        return res.status(200).json({ success: true, deleted: result.deletedCount, message: "Saari chats delete ho gayin" });
    } catch (error) {
        console.error("Delete all conversations error:", error.message);
        return res.status(500).json({ success: false, message: "Chats delete nahi ho sakin" });
    }
};