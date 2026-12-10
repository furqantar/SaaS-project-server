import mongoose from "mongoose";
import CustomerCredit from "../models/customerCredit.models.js";
import Purchase from "../models/purchase.models.js";
import {
    getInventoryOverview,
    getLowStockProducts,
    getOutOfStockProducts,
    getSalesSummary,
    getBestSellingProducts,
    getCustomerCredit,
    getRegularCustomers,
    getStaffPerformance,
    getRange
} from "./aiTools.services.js";

// =======================
// WhatsApp ke liye tayyar reports (AI ke baghair — hamesha tez aur pakki)
// =======================

const oid = (id) => new mongoose.Types.ObjectId(String(id));
const rs = (n) => `Rs ${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
const line = "━━━━━━━━━━━━━━";

const todayLabel = () =>
    new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Karachi" });

const changeText = (prev) => {
    if (!prev) return "";
    const c = prev.change_percent;
    if (!prev.revenue_rs && !c) return "";
    return c > 0 ? ` (pichle se ${c}% zyada 📈)` : c < 0 ? ` (pichle se ${Math.abs(c)}% kam 📉)` : " (pichle jitni)";
};

// Kisi period mein kitna naya udhaar diya aur kitna wapis aaya
const creditFlow = async (companyId, period) => {
    const { start, end } = getRange(period);
    const rows = await CustomerCredit.aggregate([
        { $match: { company: oid(companyId), createdAt: { $gte: start, $lt: end } } },
        { $group: { _id: "$type", total: { $sum: "$amount" } } }
    ]);
    const get = (t) => rows.find((r) => r._id === t)?.total || 0;
    return { given: get("credit"), received: get("payment") };
};

// =======================
// MENU
// =======================
export const buildMenu = (bot, userName) => `Assalam o Alaikum${userName ? ` ${userName.split(" ")[0]}` : ""}! Main *${bot}* hoon 🤖
Number bhejein ya seedha sawal likhein:

*1* — 📊 Aaj ki report
*2* — 📅 Kal ki report
*3* — 🏪 Dukaan ka khulasa (summary)
*4* — 📒 Udhaar ki list
*5* — ⚠️ Low stock (kya mangwana hai)
*6* — ⭐ Regular customers (kaun roz aata hai)
*7* — 👥 Staff report (kis ne kitna becha)

Ya kuch bhi poochein, masalan:
• iPhone kitne bache hain?
• Is hafte sab se zyada kya bika?
• Ali pe kitna udhaar hai?
• 15 November ki sale kitni thi?
• Bilal ne kya kya khareeda?
• Aakhri bill dikhao

_"menu" likhein to yeh list dobara aayegi, "reset" se nayi baat._`;

// =======================
// 1/2. DIN KI REPORT (aaj ya kal)
// =======================
export const buildDayReport = async (companyId, period = "today") => {
    const [sales, best, credit, low, out] = await Promise.all([
        getSalesSummary(companyId, period),
        getBestSellingProducts(companyId, period, 3),
        creditFlow(companyId, period),
        getLowStockProducts(companyId),
        getOutOfStockProducts(companyId)
    ]);

    const title = period === "yesterday" ? "📅 *Kal ki Report*" : `📊 *Aaj ki Report* — ${todayLabel()}`;
    const parts = [title, line];

    if (!sales.bills) {
        parts.push(period === "yesterday" ? "Kal koi sale nahi hui." : "Aaj abhi tak koi sale nahi hui.");
    } else {
        parts.push(`💰 Sale: *${rs(sales.revenue_rs)}*${changeText(sales.previous_period)}`);
        parts.push(`🧾 Bills: *${sales.bills}* (average ${rs(sales.average_bill_rs)})`);
        const pay = sales.by_payment_rs;
        parts.push(`💵 Cash ${rs(pay.cash)} • 💳 Card ${rs(pay.card)} • 📱 Online ${rs(pay.online)}`);
        if (sales.extra_discount_given_rs) parts.push(`🏷️ Discount diya: ${rs(sales.extra_discount_given_rs)}`);
        if (sales.cancelled_bills) parts.push(`❌ Cancel bills: ${sales.cancelled_bills}`);
    }

    if (best.products?.length) {
        parts.push("", "🔥 *Sab se zyada bika:*");
        best.products.forEach((p, i) => parts.push(`${i + 1}. ${p.name} — ${p.units_sold} pcs (${p.stock_left} bache)`));
    }

    if (credit.given || credit.received) {
        parts.push("", "📒 *Udhaar:*");
        if (credit.given) parts.push(`• Naya udhaar diya: ${rs(credit.given)}`);
        if (credit.received) parts.push(`• Wapis aaya: ${rs(credit.received)}`);
    }

    if (low.count || out.count) {
        parts.push("", `⚠️ Stock: ${out.count} khatam, ${low.count} khatam hone wale — *5* bhejein list ke liye`);
    }

    return parts.join("\n");
};

// =======================
// 3. DUKAAN KA KHULASA
// =======================
export const buildSummary = async (companyId) => {
    const [inv, month, credit, pending] = await Promise.all([
        getInventoryOverview(companyId),
        getSalesSummary(companyId, "month"),
        getCustomerCredit(companyId),
        Purchase.countDocuments({ company: companyId, status: "pending" })
    ]);

    return [
        "🏪 *Dukaan ka Khulasa*",
        line,
        `📦 Products: *${inv.total_products}* (${inv.categories} categories)`,
        `🔢 Stock mein units: *${inv.total_units_in_stock.toLocaleString("en-US")}*`,
        `💎 Stock ki qeemat: *${rs(inv.stock_value_rs)}*`,
        `⚠️ Low stock: ${inv.low_stock_products} • ❌ Khatam: ${inv.out_of_stock_products}`,
        "",
        `📅 Is mahine sale: *${rs(month.revenue_rs)}* (${month.bills} bills)${changeText(month.previous_period)}`,
        `📒 Kul udhaar baqi: *${rs(credit.total_credit_rs)}* (${credit.customers_with_credit} customers)`,
        pending ? `🚚 Supplier ke pending orders: ${pending}` : null
    ]
        .filter((l) => l !== null)
        .join("\n");
};

// =======================
// 4. UDHAAR KI LIST
// =======================
export const buildUdhaarList = async (companyId) => {
    const credit = await getCustomerCredit(companyId);
    if (!credit.customers_with_credit) return "📒 *Udhaar*\nKisi customer pe udhaar baqi nahi ✅";

    const rows = credit.customers.map((c, i) => `${i + 1}. ${c.name} — *${rs(c.owes_rs)}*${c.phone ? ` (${c.phone})` : ""}`);

    return [
        "📒 *Udhaar ki List*",
        line,
        ...rows,
        line,
        `Kul: *${rs(credit.total_credit_rs)}* — ${credit.customers_with_credit} customers`,
        credit.customers_with_credit > credit.customers.length ? `_(sirf top ${credit.customers.length} dikhaye)_` : null
    ]
        .filter((l) => l !== null)
        .join("\n");
};

// =======================
// 5. LOW STOCK
// =======================
export const buildLowStock = async (companyId) => {
    const [low, out] = await Promise.all([getLowStockProducts(companyId), getOutOfStockProducts(companyId)]);
    if (!low.count && !out.count) return "✅ *Stock theek hai* — koi cheez khatam nahi ho rahi.";

    const parts = ["⚠️ *Stock Alert*", line];
    if (out.count) {
        parts.push("❌ *Bilkul khatam:*");
        out.products.forEach((p) => parts.push(`• ${p.name}${p.supplier ? ` — ${p.supplier}` : ""}`));
    }
    if (low.count) {
        if (out.count) parts.push("");
        parts.push("🟠 *Khatam hone wale:*");
        low.products.forEach((p) =>
            parts.push(`• ${p.name}: ${p.stock} bache → *${p.suggested_order_qty} mangwayein*${p.supplier ? ` (${p.supplier})` : ""}`)
        );
    }
    return parts.join("\n");
};

// =======================
// 6. REGULAR CUSTOMERS
// =======================
export const buildRegulars = async (companyId) => {
    const { customers, days } = await getRegularCustomers(companyId, 30, 10);
    if (!customers.length) return "⭐ Pichle 30 din mein kisi registered customer ki sale nahi mili.";

    return [
        `⭐ *Regular Customers* (pichle ${days} din)`,
        line,
        ...customers.map(
            (c, i) => `${i + 1}. ${c.name} — ${c.days_visited} din aaya, ${c.bills} bills, ${rs(c.spent_rs)}\n    _${c.type}, aakhri dafa ${c.last_visit}_`
        )
    ].join("\n");
};

// =======================
// 7. STAFF REPORT (aaj)
// =======================
export const buildStaffReport = async (companyId, period = "today") => {
    const { staff } = await getStaffPerformance(companyId, { period });
    const title = period === "today" ? "👥 *Staff Report — Aaj*" : `👥 *Staff Report* (${period})`;
    if (!staff?.length) return `${title}\nAbhi tak kisi ne sale nahi ki.`;

    return [
        title,
        line,
        ...staff.map(
            (s, i) =>
                `${i + 1}. *${s.name}*${s.role ? ` (${s.role})` : ""}\n    ${s.bills} bills • ${rs(s.revenue_rs)}${s.discount_given_rs ? ` • discount ${rs(s.discount_given_rs)}` : ""}${s.cancelled_bills ? ` • ❌ ${s.cancelled_bills} cancel` : ""}`
        )
    ].join("\n");
};

// =======================
// SCHEDULED REPORTS
// =======================
export const buildMorningReport = async (companyId, bot) => {
    const [yesterday, low] = await Promise.all([buildDayReport(companyId, "yesterday"), buildLowStock(companyId)]);
    return [`🌅 *Subah bakhair!* — ${bot}`, "", yesterday, "", low].join("\n");
};

export const buildNightReport = async (companyId, bot) => {
    const today = await buildDayReport(companyId, "today");
    return [`🌙 *Din ka Khulasa* — ${bot}`, "", today, "", "Shab bakhair! 🤲"].join("\n");
};