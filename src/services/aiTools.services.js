import mongoose from "mongoose";
import Product from "../models/product.models.js";
import Sale from "../models/sale.models.js";
import SaleItem from "../models/saleItem.models.js";
import Purchase from "../models/purchase.models.js";
import Customer from "../models/customer.models.js";
import Category from "../models/category.models.js";
import CustomerCredit from "../models/customerCredit.models.js";
import User from "../models/user.models.js";

// =======================
// Helpers
// =======================

export const PERIODS = ["today", "yesterday", "week", "month", "last_month", "year", "all"];

const DAY = 24 * 60 * 60 * 1000;
const round2 = (n) => Math.round((n || 0) * 100) / 100;
const oid = (id) => new mongoose.Types.ObjectId(String(id));
const finalPrice = (p) => round2(p.original_price * (1 - (p.discount_percentage || 0) / 100));
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Period ke hisaab se { start, end } — end hamesha "ab" ya mahine ka aakhir
export function getRange(period = "today") {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    switch (period) {
        case "today":
            return { start: startOfToday, end: now };
        case "yesterday":
            return { start: new Date(startOfToday.getTime() - DAY), end: startOfToday };
        case "week":
            return { start: new Date(startOfToday.getTime() - 6 * DAY), end: now };
        case "month":
            return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: now };
        case "last_month":
            return { start: new Date(now.getFullYear(), now.getMonth() - 1, 1), end: new Date(now.getFullYear(), now.getMonth(), 1) };
        case "year":
            return { start: new Date(now.getFullYear(), 0, 1), end: now };
        default:
            return { start: new Date(0), end: now };
    }
}

// Pichla barabar ka period (comparison ke liye)
function previousRange(period) {
    const { start, end } = getRange(period);
    if (period === "all") return null;
    if (period === "month") {
        const s = new Date(start.getFullYear(), start.getMonth() - 1, 1);
        const e = new Date(s.getFullYear(), s.getMonth(), Math.min(end.getDate(), new Date(s.getFullYear(), s.getMonth() + 1, 0).getDate()), end.getHours(), end.getMinutes());
        return { start: s, end: e };
    }
    const len = end.getTime() - start.getTime();
    return { start: new Date(start.getTime() - len), end: start };
}

const pct = (cur, prev) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : cur > 0 ? 100 : 0);

// =======================
// 1. INVENTORY OVERVIEW
// =======================
export const getInventoryOverview = async (companyId) => {
    const [row] = await Product.aggregate([
        { $match: { company: oid(companyId), isActive: true } },
        {
            $group: {
                _id: null,
                total_products: { $sum: 1 },
                total_units: { $sum: "$stock_quantity" },
                stock_value: { $sum: { $multiply: ["$stock_quantity", "$original_price"] } },
                out_of_stock: { $sum: { $cond: [{ $lte: ["$stock_quantity", 0] }, 1, 0] } },
                low_stock: {
                    $sum: {
                        $cond: [{ $and: [{ $gt: ["$stock_quantity", 0] }, { $lte: ["$stock_quantity", "$low_stock_alert"] }] }, 1, 0]
                    }
                }
            }
        }
    ]);

    const categories = await Category.countDocuments({ company: companyId });

    return {
        total_products: row?.total_products || 0,
        total_units_in_stock: row?.total_units || 0,
        stock_value_rs: round2(row?.stock_value),
        low_stock_products: row?.low_stock || 0,
        out_of_stock_products: row?.out_of_stock || 0,
        categories
    };
};

// =======================
// 2. SEARCH PRODUCTS (stock, price, jagah, supplier)
// =======================
export const searchProducts = async (companyId, query = "") => {
    const q = String(query).trim().slice(0, 60);
    if (!q) return { error: "Product ka naam batayein" };

    const rx = { $regex: escapeRegex(q), $options: "i" };
    const cats = await Category.find({ company: companyId, category_name: rx }).select("_id");

    const products = await Product.find({
        company: companyId,
        isActive: true,
        $or: [{ product_name: rx }, { sku: rx }, { category: { $in: cats.map((c) => c._id) } }]
    })
        .populate("category", "category_name")
        .populate("supplier", "supplier_name phone")
        .limit(10);

    if (!products.length) return { found: 0, message: `"${q}" naam ka koi product nahi mila` };

    return {
        found: products.length,
        products: products.map((p) => ({
            name: p.product_name,
            sku: p.sku || null,
            category: p.category?.category_name || null,
            stock: p.stock_quantity,
            low_stock_alert: p.low_stock_alert,
            status: p.stock_quantity <= 0 ? "out_of_stock" : p.stock_quantity <= p.low_stock_alert ? "low_stock" : "in_stock",
            price_rs: p.original_price,
            discount_percent: p.discount_percentage || 0,
            sale_price_rs: finalPrice(p),
            location: [p.shelf_no && `Shelf ${p.shelf_no}`, p.row_no && `Row ${p.row_no}`].filter(Boolean).join(", ") || null,
            supplier: p.supplier ? `${p.supplier.supplier_name}${p.supplier.phone ? ` (${p.supplier.phone})` : ""}` : null
        }))
    };
};

// =======================
// 3. LOW STOCK (khatam hone wala, 0 nahi) — supplier aur kitna mangwana hai ke saath
// =======================
export const getLowStockProducts = async (companyId) => {
    const products = await Product.find({
        company: companyId,
        isActive: true,
        stock_quantity: { $gt: 0 },
        $expr: { $lte: ["$stock_quantity", "$low_stock_alert"] }
    })
        .populate("supplier", "supplier_name phone")
        .sort({ stock_quantity: 1 })
        .limit(25);

    return {
        count: products.length,
        products: products.map((p) => ({
            name: p.product_name,
            stock: p.stock_quantity,
            alert_at: p.low_stock_alert,
            suggested_order_qty: Math.max(p.low_stock_alert * 2 - p.stock_quantity, p.low_stock_alert || 1),
            supplier: p.supplier ? `${p.supplier.supplier_name}${p.supplier.phone ? ` (${p.supplier.phone})` : ""}` : null
        }))
    };
};

// =======================
// 4. OUT OF STOCK (bilkul khatam)
// =======================
export const getOutOfStockProducts = async (companyId) => {
    const products = await Product.find({ company: companyId, isActive: true, stock_quantity: { $lte: 0 } })
        .populate("supplier", "supplier_name phone")
        .limit(25);

    return {
        count: products.length,
        products: products.map((p) => ({
            name: p.product_name,
            supplier: p.supplier ? `${p.supplier.supplier_name}${p.supplier.phone ? ` (${p.supplier.phone})` : ""}` : null
        }))
    };
};

// =======================
// 5. SALES SUMMARY (pichle period se muqabla bhi)
// =======================
const summarize = async (companyId, range) => {
    const [row] = await Sale.aggregate([
        { $match: { company: oid(companyId), status: "completed", createdAt: { $gte: range.start, $lt: range.end } } },
        {
            $group: {
                _id: null,
                bills: { $sum: 1 },
                revenue: { $sum: "$final_amount" },
                discount: { $sum: "$extra_discount" },
                cash: { $sum: { $cond: [{ $eq: ["$payment_method", "cash"] }, "$final_amount", 0] } },
                card: { $sum: { $cond: [{ $eq: ["$payment_method", "card"] }, "$final_amount", 0] } },
                online: { $sum: { $cond: [{ $eq: ["$payment_method", "online"] }, "$final_amount", 0] } }
            }
        }
    ]);
    return row || { bills: 0, revenue: 0, discount: 0, cash: 0, card: 0, online: 0 };
};

export const getSalesSummary = async (companyId, period = "today") => {
    const p = PERIODS.includes(period) ? period : "today";
    const cur = await summarize(companyId, getRange(p));
    const prevRange = previousRange(p);
    const prev = prevRange ? await summarize(companyId, prevRange) : null;

    const cancelled = await Sale.countDocuments({
        company: companyId,
        status: "cancelled",
        createdAt: { $gte: getRange(p).start, $lt: getRange(p).end }
    });

    return {
        period: p,
        bills: cur.bills,
        revenue_rs: round2(cur.revenue),
        average_bill_rs: cur.bills ? round2(cur.revenue / cur.bills) : 0,
        extra_discount_given_rs: round2(cur.discount),
        by_payment_rs: { cash: round2(cur.cash), card: round2(cur.card), online: round2(cur.online) },
        cancelled_bills: cancelled,
        previous_period: prev ? { bills: prev.bills, revenue_rs: round2(prev.revenue), change_percent: pct(cur.revenue, prev.revenue) } : null
    };
};

// =======================
// 6. BEST SELLING PRODUCTS
// =======================
export const getBestSellingProducts = async (companyId, period = "month", limit = 5) => {
    const { start, end } = getRange(PERIODS.includes(period) ? period : "month");
    const n = Math.min(Math.max(Number(limit) || 5, 1), 15);

    const results = await SaleItem.aggregate([
        { $match: { company: oid(companyId), createdAt: { $gte: start, $lt: end } } },
        { $lookup: { from: Sale.collection.name, localField: "sale", foreignField: "_id", as: "s" } },
        { $unwind: "$s" },
        { $match: { "s.status": "completed" } },
        { $group: { _id: "$product", units_sold: { $sum: "$quantity" }, revenue: { $sum: "$subtotal" } } },
        { $sort: { units_sold: -1 } },
        { $limit: n },
        { $lookup: { from: Product.collection.name, localField: "_id", foreignField: "_id", as: "product" } },
        { $unwind: "$product" },
        {
            $project: {
                _id: 0,
                name: "$product.product_name",
                units_sold: 1,
                revenue_rs: { $round: ["$revenue", 2] },
                stock_left: "$product.stock_quantity"
            }
        }
    ]);

    return { period, products: results };
};

// =======================
// 7. SLOW MOVING (stock pada hai lekin bik nahi raha)
// =======================
export const getSlowMovingProducts = async (companyId, days = 30) => {
    const d = Math.min(Math.max(Number(days) || 30, 7), 365);
    const since = new Date(Date.now() - d * DAY);

    const sold = await SaleItem.distinct("product", { company: oid(companyId), createdAt: { $gte: since } });

    const products = await Product.find({
        company: companyId,
        isActive: true,
        stock_quantity: { $gt: 0 },
        _id: { $nin: sold },
        createdAt: { $lt: since }
    })
        .sort({ stock_quantity: -1 })
        .limit(15);

    return {
        days: d,
        count: products.length,
        products: products.map((p) => ({
            name: p.product_name,
            stock: p.stock_quantity,
            stuck_value_rs: round2(p.stock_quantity * p.original_price)
        }))
    };
};

// =======================
// 8. CUSTOMERS — udhaar aur top khareedar
// =======================
export const getCustomerCredit = async (companyId) => {
    const customers = await Customer.find({ company: companyId, isActive: true, credit_balance: { $gt: 0 } })
        .sort({ credit_balance: -1 })
        .limit(20)
        .select("customer_name phone credit_balance");

    return {
        customers_with_credit: customers.length,
        total_credit_rs: round2(customers.reduce((t, c) => t + c.credit_balance, 0)),
        customers: customers.map((c) => ({ name: c.customer_name, phone: c.phone || null, owes_rs: c.credit_balance }))
    };
};

export const getTopCustomers = async (companyId, period = "month", limit = 5) => {
    const { start, end } = getRange(PERIODS.includes(period) ? period : "month");
    const n = Math.min(Math.max(Number(limit) || 5, 1), 15);

    const rows = await Sale.aggregate([
        { $match: { company: oid(companyId), status: "completed", customer: { $ne: null }, createdAt: { $gte: start, $lt: end } } },
        { $group: { _id: "$customer", spent: { $sum: "$final_amount" }, bills: { $sum: 1 } } },
        { $sort: { spent: -1 } },
        { $limit: n },
        { $lookup: { from: Customer.collection.name, localField: "_id", foreignField: "_id", as: "c" } },
        { $unwind: "$c" },
        { $project: { _id: 0, name: "$c.customer_name", phone: "$c.phone", bills: 1, spent_rs: { $round: ["$spent", 2] } } }
    ]);

    const walkIn = await Sale.countDocuments({ company: companyId, status: "completed", customer: null, createdAt: { $gte: start, $lt: end } });

    return { period, customers: rows, walk_in_bills: walkIn };
};

// =======================
// 8b. REGULAR CUSTOMERS — kaun baar baar (roz) aata hai
// =======================
export const getRegularCustomers = async (companyId, days = 30, limit = 10) => {
    const d = Math.min(Math.max(Number(days) || 30, 7), 365);
    const n = Math.min(Math.max(Number(limit) || 10, 1), 20);
    const since = new Date(Date.now() - d * DAY);

    const rows = await Sale.aggregate([
        { $match: { company: oid(companyId), status: "completed", customer: { $ne: null }, createdAt: { $gte: since } } },
        {
            $group: {
                _id: "$customer",
                visit_days: { $addToSet: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Karachi" } } },
                bills: { $sum: 1 },
                spent: { $sum: "$final_amount" },
                last_visit: { $max: "$createdAt" }
            }
        },
        { $addFields: { days_visited: { $size: "$visit_days" } } },
        { $sort: { days_visited: -1, spent: -1 } },
        { $limit: n },
        { $lookup: { from: Customer.collection.name, localField: "_id", foreignField: "_id", as: "c" } },
        { $unwind: "$c" },
        {
            $project: {
                _id: 0,
                name: "$c.customer_name",
                phone: "$c.phone",
                days_visited: 1,
                bills: 1,
                spent_rs: { $round: ["$spent", 2] },
                last_visit: 1
            }
        }
    ]);

    return {
        days: d,
        customers: rows.map((r) => ({
            ...r,
            last_visit: r.last_visit ? new Date(r.last_visit).toISOString().slice(0, 10) : null,
            // Pichle d din mein kitne din aaya — 70%+ = roz aane wala
            type: r.days_visited >= Math.ceil(d * 0.7) ? "roz aata hai" : r.days_visited >= Math.ceil(d / 4) ? "aksar aata hai" : "kabhi kabhi"
        }))
    };
};

// =======================
// 9. PURCHASES SUMMARY (khareedari + pending orders)
// =======================
export const getPurchasesSummary = async (companyId, period = "month") => {
    const { start, end } = getRange(PERIODS.includes(period) ? period : "month");

    const [received, pending] = await Promise.all([
        Purchase.aggregate([
            { $match: { company: oid(companyId), status: "received", purchase_date: { $gte: start, $lt: end } } },
            { $group: { _id: null, count: { $sum: 1 }, total: { $sum: "$total_amount" } } }
        ]),
        Purchase.find({ company: companyId, status: "pending" }).populate("supplier", "supplier_name").sort({ purchase_date: -1 }).limit(10)
    ]);

    return {
        period,
        received_purchases: received[0]?.count || 0,
        received_total_rs: round2(received[0]?.total),
        pending_orders: pending.map((p) => ({
            supplier: p.supplier?.supplier_name || null,
            amount_rs: p.total_amount,
            ordered_on: p.purchase_date.toISOString().slice(0, 10)
        }))
    };
};

// =======================
// 10. CATEGORY SUMMARY
// =======================
export const getCategorySummary = async (companyId) => {
    const rows = await Product.aggregate([
        { $match: { company: oid(companyId), isActive: true } },
        {
            $group: {
                _id: "$category",
                products: { $sum: 1 },
                units: { $sum: "$stock_quantity" },
                value: { $sum: { $multiply: ["$stock_quantity", "$original_price"] } }
            }
        },
        { $lookup: { from: Category.collection.name, localField: "_id", foreignField: "_id", as: "c" } },
        { $unwind: { path: "$c", preserveNullAndEmptyArrays: true } },
        { $project: { _id: 0, category: { $ifNull: ["$c.category_name", "Bina category"] }, products: 1, units: 1, stock_value_rs: { $round: ["$value", 2] } } },
        { $sort: { stock_value_rs: -1 } }
    ]);

    return { categories: rows };
};

// =======================
// 11. KOI BHI TAREEKH / TAREEKHON KI RANGE
// =======================
// Tareekh "YYYY-MM-DD" (Pakistan ka din: raat 12 se raat 12)
const parseDay = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "").trim());
    if (!m) return null;
    const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00+05:00`);
    return Number.isNaN(d.getTime()) ? null : d;
};

const pkDate = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" }); // 2026-12-10
const pkDateTime = (d) =>
    new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });

// period ("today", "month"...) ya from/to tareekhein — dono chalte hain
export const resolveRange = ({ period, from, to } = {}) => {
    const f = parseDay(from);
    if (from && !f) return { error: `Tareekh samajh nahi aayi: "${from}" (YYYY-MM-DD likhein)` };
    if (f) {
        const t = parseDay(to) || f;
        const end = new Date(t.getTime() + DAY);
        if (end <= f) return { error: "'to' tareekh 'from' se pehle hai" };
        if (end - f > 400 * DAY) return { error: "Zyada se zyada 400 din ki range" };
        return { start: f, end, label: from === (to || from) ? from : `${from} se ${to}` };
    }
    const p = PERIODS.includes(period) ? period : "today";
    return { ...getRange(p), label: p };
};

const bestSellersBetween = async (companyId, start, end, n = 5) =>
    SaleItem.aggregate([
        { $match: { company: oid(companyId), createdAt: { $gte: start, $lt: end } } },
        { $lookup: { from: Sale.collection.name, localField: "sale", foreignField: "_id", as: "s" } },
        { $unwind: "$s" },
        { $match: { "s.status": "completed" } },
        { $group: { _id: "$product", units_sold: { $sum: "$quantity" }, revenue: { $sum: "$subtotal" } } },
        { $sort: { units_sold: -1 } },
        { $limit: n },
        { $lookup: { from: Product.collection.name, localField: "_id", foreignField: "_id", as: "product" } },
        { $unwind: "$product" },
        { $project: { _id: 0, name: "$product.product_name", units_sold: 1, revenue_rs: { $round: ["$revenue", 2] } } }
    ]);

export const getSalesForDates = async (companyId, from, to) => {
    const range = resolveRange({ from, to });
    if (range.error) return { error: range.error };

    const [cur, cancelled, best] = await Promise.all([
        summarize(companyId, range),
        Sale.countDocuments({ company: companyId, status: "cancelled", createdAt: { $gte: range.start, $lt: range.end } }),
        bestSellersBetween(companyId, range.start, range.end, 5)
    ]);

    // 31 din tak har din ka alag hisaab
    let daily = null;
    if (range.end - range.start <= 31 * DAY) {
        daily = await Sale.aggregate([
            { $match: { company: oid(companyId), status: "completed", createdAt: { $gte: range.start, $lt: range.end } } },
            {
                $group: {
                    _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Karachi" } },
                    bills: { $sum: 1 },
                    revenue: { $sum: "$final_amount" }
                }
            },
            { $sort: { _id: 1 } },
            { $project: { _id: 0, date: "$_id", bills: 1, revenue_rs: { $round: ["$revenue", 2] } } }
        ]);
    }

    return {
        dates: range.label,
        bills: cur.bills,
        revenue_rs: round2(cur.revenue),
        average_bill_rs: cur.bills ? round2(cur.revenue / cur.bills) : 0,
        extra_discount_given_rs: round2(cur.discount),
        by_payment_rs: { cash: round2(cur.cash), card: round2(cur.card), online: round2(cur.online) },
        cancelled_bills: cancelled,
        best_sellers: best,
        daily
    };
};

// =======================
// 12. STAFF REPORT — kis ne kitna becha
// =======================
export const getStaffPerformance = async (companyId, { period, from, to } = {}) => {
    const range = resolveRange({ period: period || (from ? undefined : "today"), from, to });
    if (range.error) return { error: range.error };

    const rows = await Sale.aggregate([
        { $match: { company: oid(companyId), createdAt: { $gte: range.start, $lt: range.end } } },
        {
            $group: {
                _id: "$soldBy",
                bills: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
                revenue: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$final_amount", 0] } },
                discount: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$extra_discount", 0] } },
                cancelled: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } }
            }
        },
        { $sort: { revenue: -1 } },
        { $lookup: { from: User.collection.name, localField: "_id", foreignField: "_id", as: "u" } },
        { $unwind: { path: "$u", preserveNullAndEmptyArrays: true } },
        {
            $project: {
                _id: 0,
                name: { $ifNull: ["$u.name", "Purana staff"] },
                role: "$u.role",
                bills: 1,
                revenue_rs: { $round: ["$revenue", 2] },
                discount_given_rs: { $round: ["$discount", 2] },
                cancelled_bills: "$cancelled"
            }
        }
    ]);

    return {
        dates: range.label,
        staff: rows.map((r) => ({ ...r, average_bill_rs: r.bills ? round2(r.revenue_rs / r.bills) : 0 }))
    };
};

// =======================
// 13. EK CUSTOMER KI POORI HISTORY (khareedari + khata)
// =======================
export const getCustomerHistory = async (companyId, query = "") => {
    const q = String(query).trim().slice(0, 60);
    if (!q) return { error: "Customer ka naam ya phone batayein" };

    const rx = { $regex: escapeRegex(q), $options: "i" };
    const matches = await Customer.find({ company: companyId, $or: [{ customer_name: rx }, { phone: rx }] })
        .select("customer_name phone credit_balance isActive createdAt")
        .limit(8);

    if (!matches.length) return { found: 0, message: `"${q}" naam ka koi customer nahi mila` };

    const exact = matches.find((c) => c.customer_name.toLowerCase() === q.toLowerCase());
    if (!exact && matches.length > 1) {
        return {
            found: matches.length,
            message: "Kai customers mile — kaunsa?",
            matches: matches.map((c) => ({ name: c.customer_name, phone: c.phone || null }))
        };
    }

    const c = exact || matches[0];

    const [stats] = await Sale.aggregate([
        { $match: { company: oid(companyId), customer: c._id, status: "completed" } },
        { $group: { _id: null, bills: { $sum: 1 }, spent: { $sum: "$final_amount" }, first: { $min: "$createdAt" }, last: { $max: "$createdAt" } } }
    ]);

    const recent = await Sale.find({ company: companyId, customer: c._id })
        .sort({ createdAt: -1 })
        .limit(8)
        .populate("soldBy", "name");

    const items = await SaleItem.find({ sale: { $in: recent.map((s) => s._id) } }).populate("product", "product_name");

    const saleIds = await Sale.find({ company: companyId, customer: c._id, status: "completed" }).distinct("_id");
    const topProducts = await SaleItem.aggregate([
        { $match: { sale: { $in: saleIds.slice(0, 1000) } } },
        { $group: { _id: "$product", qty: { $sum: "$quantity" } } },
        { $sort: { qty: -1 } },
        { $limit: 5 },
        { $lookup: { from: Product.collection.name, localField: "_id", foreignField: "_id", as: "p" } },
        { $unwind: "$p" },
        { $project: { _id: 0, name: "$p.product_name", qty: 1 } }
    ]);

    const khata = await CustomerCredit.find({ company: companyId, customer: c._id }).sort({ createdAt: -1 }).limit(10);

    return {
        name: c.customer_name,
        phone: c.phone || null,
        udhaar_baqi_rs: c.credit_balance || 0,
        total_bills: stats?.bills || 0,
        total_spent_rs: round2(stats?.spent),
        first_visit: stats?.first ? pkDate(stats.first) : null,
        last_visit: stats?.last ? pkDate(stats.last) : null,
        most_bought: topProducts,
        recent_bills: recent.map((s) => ({
            bill_no: String(s._id).slice(-6).toUpperCase(),
            date: pkDateTime(s.createdAt),
            amount_rs: s.final_amount,
            status: s.status,
            payment: s.payment_method,
            sold_by: s.soldBy?.name || null,
            items: items
                .filter((i) => String(i.sale) === String(s._id))
                .map((i) => `${i.product?.product_name || "Product"} x${i.quantity}`)
                .join(", ")
        })),
        khata_entries: khata.map((k) => ({
            date: pkDateTime(k.createdAt),
            type: k.type === "credit" ? "udhaar liya" : "paise diye",
            amount_rs: k.amount,
            balance_after_rs: k.balance_after,
            note: k.note || null
        }))
    };
};

// =======================
// 14. EK BILL KI TAFSEEL
// =======================
// ref: "last" (aakhri bill), poori ID, ya ID ke aakhri 4-6 huroof (receipt pe jo bill number ho)
export const getBillDetails = async (companyId, ref = "last") => {
    const r = String(ref || "last")
        .trim()
        .toLowerCase()
        .replace(/^#/, "")
        .replace(/\s+/g, "");

    let sale = null;
    if (["last", "latest", "aakhri", "akhri", "aakhribill", ""].includes(r)) {
        sale = await Sale.findOne({ company: companyId }).sort({ createdAt: -1 });
    } else if (/^[0-9a-f]{24}$/.test(r)) {
        sale = await Sale.findOne({ _id: r, company: companyId });
    } else if (/^[0-9a-f]{4,23}$/.test(r)) {
        const recent = await Sale.find({ company: companyId }).sort({ createdAt: -1 }).limit(5000).select("_id");
        const hits = recent.filter((s) => String(s._id).endsWith(r));
        if (hits.length > 1) return { error: `"${ref}" se ${hits.length} bills milte hain — poora bill number batayein` };
        if (hits.length === 1) sale = await Sale.findById(hits[0]._id);
    } else {
        return { error: `Bill number samajh nahi aaya: "${ref}"` };
    }

    if (!sale) return { found: false, message: `Bill "${ref}" nahi mila` };

    await sale.populate([
        { path: "customer", select: "customer_name phone" },
        { path: "soldBy", select: "name role" }
    ]);
    const items = await SaleItem.find({ sale: sale._id }).populate("product", "product_name");

    return {
        bill_no: String(sale._id).slice(-6).toUpperCase(),
        date: pkDateTime(sale.createdAt),
        status: sale.status,
        customer: sale.customer ? `${sale.customer.customer_name}${sale.customer.phone ? ` (${sale.customer.phone})` : ""}` : "Walk-in",
        sold_by: sale.soldBy?.name || null,
        items: items.map((i) => ({
            product: i.product?.product_name || "Product",
            qty: i.quantity,
            price_rs: i.quantity ? round2(i.subtotal / i.quantity) : 0,
            line_total_rs: i.subtotal
        })),
        total_rs: sale.total_amount,
        extra_discount_rs: sale.extra_discount || 0,
        final_rs: sale.final_amount,
        payment: sale.payment_method
    };
};