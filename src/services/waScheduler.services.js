import User from "../models/user.models.js";
import Company from "../models/company.models.js";
import Product from "../models/product.models.js";
import { getConnectedCompanyIds, sendWhatsAppMessage } from "./whatsapp.service.js";
import { buildMorningReport, buildNightReport } from "./waReports.services.js";
import { getCompanyFeatures } from "../utils/planFeatures.js";

// =======================
// Khud se jane wale WhatsApp messages: subah ki report, raat ka khulasa, low stock alert
// Sirf us server pe chalta hai jahan WhatsApp juda hai (server.js se start hota hai, Vercel pe nahi)
// =======================

const TZ = "Asia/Karachi";
const MORNING = process.env.WA_MORNING_REPORT || "09:00";
const NIGHT = process.env.WA_NIGHT_REPORT || "22:00";
const LOW_STOCK_EVERY_MS = 10 * 60 * 1000; // har 10 minute stock check

const sent = new Set(); // "companyId:morning:2026-12-10" — ek din mein ek hi dafa
const alertedProducts = new Map(); // companyId -> Set(productId) jin ka alert aaj ja chuka

// Pakistan ka abhi ka waqt "HH:MM" aur aaj ki tareekh
const nowPK = () => {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-GB", {
            timeZone: TZ,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false
        })
            .formatToParts(new Date())
            .map((p) => [p.type, p.value])
    );
    return { time: `${parts.hour}:${parts.minute}`, date: `${parts.year}-${parts.month}-${parts.day}` };
};

const toMinutes = (hhmm) => {
    const [h, m] = String(hhmm).split(":").map(Number);
    return (h || 0) * 60 + (m || 0);
};

// Owner/manager jin ka WhatsApp number link hai
const recipientsOf = async (companyId) =>
    User.find({
        company: companyId,
        role: { $in: ["owner", "manager"] },
        isActive: { $ne: false },
        whatsapp_id: { $exists: true, $ne: null }
    }).select("whatsapp_id");

const sendToCompany = async (companyId, text) => {
    const users = await recipientsOf(companyId);
    for (const u of users) {
        await sendWhatsAppMessage(companyId, u.whatsapp_id, text);
    }
    return users.length;
};

// Sirf woh companies jin ka WhatsApp juda hai aur plan mein WhatsApp hai
const activeCompanies = async () => {
    const ids = getConnectedCompanyIds();
    const result = [];
    for (const id of ids) {
        try {
            if ((await getCompanyFeatures(id)).whatsapp) result.push(id);
        } catch {
            /* company nahi mili — chhodo */
        }
    }
    return result;
};

// =======================
// SUBAH / RAAT KI REPORT
// =======================
const runScheduledReports = async () => {
    const { time, date } = nowPK();
    // Waqt aa gaya ho aur 2 ghante tak (server restart ya minute chhoot jaye tab bhi report chali jaye)
    const due = (at) => {
        const now = toMinutes(time);
        const target = toMinutes(at);
        return now >= target && now < target + 120;
    };
    const jobs = [];
    if (due(MORNING)) jobs.push(["morning", buildMorningReport]);
    if (due(NIGHT)) jobs.push(["night", buildNightReport]);
    if (!jobs.length) return;

    for (const companyId of await activeCompanies()) {
        const bot = (await Company.findById(companyId).select("bot_name"))?.bot_name || "AI Copilot";
        for (const [type, build] of jobs) {
            const key = `${companyId}:${type}:${date}`;
            if (sent.has(key)) continue;
            sent.add(key);
            try {
                const text = await build(companyId, bot);
                const n = await sendToCompany(companyId, text);
                console.log(`📨 ${type === "morning" ? "Subah" : "Raat"} ki report bheji (company ${companyId}, ${n} numbers)`);
            } catch (err) {
                console.error(`WhatsApp ${type} report error (${companyId}):`, err.message);
            }
        }
    }

    // Purane din ki keys saaf
    for (const k of sent) if (!k.endsWith(date)) sent.delete(k);
};

// =======================
// LOW STOCK ALERT — jaise hi koi cheez alert limit tak aaye
// =======================
let lastAlertDate = null;

const runLowStockAlerts = async () => {
    const { date } = nowPK();
    if (lastAlertDate !== date) {
        alertedProducts.clear(); // naya din — dobara yaad dila sakte hain
        lastAlertDate = date;
    }

    for (const companyId of await activeCompanies()) {
        try {
            const lowProducts = await Product.find({
                company: companyId,
                isActive: true,
                $expr: { $lte: ["$stock_quantity", "$low_stock_alert"] }
            })
                .select("product_name stock_quantity low_stock_alert")
                .sort({ stock_quantity: 1 })
                .limit(30);

            const already = alertedProducts.get(companyId) || new Set();
            const lowIds = new Set(lowProducts.map((p) => String(p._id)));

            // Jo product dobara bhar gaya, us ko yaad se hatao — agli dafa kam ho to phir alert
            for (const id of already) if (!lowIds.has(id)) already.delete(id);

            const fresh = lowProducts.filter((p) => !already.has(String(p._id)));
            alertedProducts.set(companyId, already);
            if (!fresh.length) continue;

            fresh.forEach((p) => already.add(String(p._id)));

            const lines = fresh.map((p) =>
                p.stock_quantity <= 0 ? `❌ ${p.product_name} — *khatam*` : `🟠 ${p.product_name} — sirf *${p.stock_quantity}* bache`
            );
            const text = ["⚠️ *Stock Alert*", "", ...lines, "", "Poori list ke liye *5* bhejein."].join("\n");

            await sendToCompany(companyId, text);
            console.log(`⚠️ Low stock alert bheja (company ${companyId}, ${fresh.length} products)`);
        } catch (err) {
            console.error(`Low stock alert error (${companyId}):`, err.message);
        }
    }
};

// =======================
// START (server.js se ek dafa)
// =======================
let started = false;

export const startWhatsAppScheduler = () => {
    if (started) return;
    started = true;

    // Har minute check: report ka waqt hua?
    setInterval(() => runScheduledReports().catch((e) => console.error("Report scheduler error:", e.message)), 60 * 1000).unref();

    // Low stock: pehli dafa 2 minute baad (WhatsApp jud jaye), phir har 10 minute
    setTimeout(() => {
        runLowStockAlerts().catch((e) => console.error("Low stock scheduler error:", e.message));
        setInterval(() => runLowStockAlerts().catch((e) => console.error("Low stock scheduler error:", e.message)), LOW_STOCK_EVERY_MS).unref();
    }, 2 * 60 * 1000).unref();

    console.log(`⏰ WhatsApp reports: subah ${MORNING}, raat ${NIGHT} (Pakistan time) + low stock alerts`);
};