import mongoose from "mongoose";
import Product from "../models/product.models.js";
import Sale from "../models/sale.models.js";
import SaleItem from "../models/saleItem.models.js";
import Purchase from "../models/purchase.models.js";
import Customer from "../models/customer.models.js";
import Category from "../models/category.models.js";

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