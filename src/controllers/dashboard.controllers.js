import mongoose from "mongoose";
import Sale from "../models/sale.models.js";
import SaleItem from "../models/saleItem.models.js";
import Purchase from "../models/purchase.models.js";
import PurchaseItem from "../models/purchaseItem.models.js";
import Product from "../models/product.models.js";
import Customer from "../models/customer.models.js";
import Supplier from "../models/supplier.models.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const VALID_RANGES = ["1W", "1M", "3M", "6M", "1Y"];

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Pichle period ke muqable mein kitna % badla (prev 0 ho to 100% ya 0%)
const pctChange = (current, previous) => {
    if (!previous) return current > 0 ? 100 : 0;
    return Math.round(((current - previous) / previous) * 1000) / 10;
};

// Chart ke buckets: 1W/1M = daily, 3M = weekly, 6M/1Y = monthly.
// Totals bhi isi bucket range se nikalte hain, taake chart aur cards ka total match kare.
function buildBuckets(range, now) {
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrowStart = new Date(todayStart.getTime() + DAY_MS);
    const buckets = [];

    if (range === "1W" || range === "1M") {
        const days = range === "1W" ? 7 : 30;
        for (let i = days - 1; i >= 0; i--) {
            const from = new Date(todayStart.getTime() - i * DAY_MS);
            const to = new Date(from.getTime() + DAY_MS);
            const label =
                range === "1W"
                    ? from.toLocaleDateString("en-US", { weekday: "short" })
                    : String(from.getDate());
            buckets.push({ from, to, label, sales: 0, purchases: 0 });
        }
    } else if (range === "3M") {
        for (let i = 12; i >= 0; i--) {
            const to = new Date(tomorrowStart.getTime() - i * 7 * DAY_MS);
            const from = new Date(to.getTime() - 7 * DAY_MS);
            const label = from.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
            buckets.push({ from, to, label, sales: 0, purchases: 0 });
        }
    } else {
        const months = range === "6M" ? 6 : 12;
        for (let i = months - 1; i >= 0; i--) {
            const from = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const to = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
            const label = from.toLocaleDateString("en-US", { month: "short" });
            buckets.push({ from, to, label, sales: 0, purchases: 0 });
        }
    }

    return buckets;
}

const lowStockFilter = (companyId) => ({
    company: companyId,
    isActive: true,
    stock_quantity: { $gt: 0 },
    $expr: { $lte: ["$stock_quantity", "$low_stock_alert"] }
});

// =======================
// GET /api/dashboard/summary?range=1W|1M|3M|6M|1Y
// =======================
export const getDashboardSummary = async (req, res) => {
    try {
        if (!req.user.company) {
            return res.status(400).json({
                success: false,
                message: "Please create a company first"
            });
        }

        const range = VALID_RANGES.includes(req.query.range) ? req.query.range : "1M";
        const companyId = new mongoose.Types.ObjectId(String(req.user.company));

        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        const buckets = buildBuckets(range, now);
        const start = buckets[0].from;
        const end = buckets[buckets.length - 1].to;
        const prevStart = new Date(start.getTime() - (end.getTime() - start.getTime()));

        // Current + pichle period ke documents ek hi dafa utha lete hain
        const [salesDocs, cancelledDocs, purchaseDocs, receivedPurchaseIds] = await Promise.all([
            Sale.find({ company: companyId, status: "completed", createdAt: { $gte: prevStart } })
                .select("final_amount extra_discount createdAt customer")
                .lean(),
            Sale.find({ company: companyId, status: "cancelled", updatedAt: { $gte: prevStart } })
                .select("final_amount updatedAt")
                .lean(),
            Purchase.find({ company: companyId, status: "received", createdAt: { $gte: prevStart } })
                .select("total_amount createdAt")
                .lean(),
            Purchase.find({ company: companyId, status: "received" }).distinct("_id")
        ]);

        const within = (doc, field, from, to) => doc[field] >= from && doc[field] < to;
        const current = (docs, field = "createdAt") => docs.filter((d) => within(d, field, start, end));
        const previous = (docs, field = "createdAt") => docs.filter((d) => within(d, field, prevStart, start));
        const total = (docs, key) => docs.reduce((sum, d) => sum + (d[key] || 0), 0);

        const curSales = current(salesDocs);
        const prevSales = previous(salesDocs);
        const curCancelled = current(cancelledDocs, "updatedAt");
        const prevCancelled = previous(cancelledDocs, "updatedAt");
        const curPurchases = current(purchaseDocs);
        const prevPurchases = previous(purchaseDocs);

        // Chart buckets bharo
        curSales.forEach((d) => {
            const bucket = buckets.find((b) => d.createdAt >= b.from && d.createdAt < b.to);
            if (bucket) bucket.sales += d.final_amount || 0;
        });
        curPurchases.forEach((d) => {
            const bucket = buckets.find((b) => d.createdAt >= b.from && d.createdAt < b.to);
            if (bucket) bucket.purchases += d.total_amount || 0;
        });

        // Average purchase cost per product (received purchases se, weighted)
        const costAgg = receivedPurchaseIds.length
            ? await PurchaseItem.aggregate([
                  { $match: { company: companyId, purchase: { $in: receivedPurchaseIds } } },
                  { $group: { _id: "$product", qty: { $sum: "$quantity" }, cost: { $sum: "$subtotal" } } }
              ])
            : [];
        const avgCost = new Map(costAgg.map((c) => [String(c._id), c.qty ? c.cost / c.qty : 0]));

        const groupItems = (sales) =>
            sales.length
                ? SaleItem.aggregate([
                      { $match: { company: companyId, sale: { $in: sales.map((s) => s._id) } } },
                      {
                          $group: {
                              _id: "$product",
                              quantity: { $sum: "$quantity" },
                              revenue: { $sum: "$subtotal" }
                          }
                      }
                  ])
                : Promise.resolve([]);

        const [curItems, prevItems] = await Promise.all([groupItems(curSales), groupItems(prevSales)]);

        // Estimated profit = sale revenue - (qty x average purchase cost) - sale-level extra discounts.
        // Jis product ki koi received purchase nahi, uski cost 0 maani jati hai (isliye "estimated").
        const profitOf = (items, sales) =>
            items.reduce(
                (sum, i) => sum + i.revenue - i.quantity * (avgCost.get(String(i._id)) || 0),
                0
            ) - total(sales, "extra_discount");

        // Product details (naam, category) top products aur categories ke liye
        const productIds = curItems.map((i) => i._id);
        const products = productIds.length
            ? await Product.find({ _id: { $in: productIds } })
                  .select("product_name category")
                  .populate("category", "category_name")
                  .lean()
            : [];
        const productMap = new Map(products.map((p) => [String(p._id), p]));

        const topProducts = [...curItems]
            .sort((a, b) => b.quantity - a.quantity)
            .slice(0, 5)
            .map((i) => {
                const p = productMap.get(String(i._id));
                return {
                    product_id: String(i._id),
                    name: p?.product_name || "Deleted product",
                    category: p?.category?.category_name || "-",
                    quantity: i.quantity,
                    revenue: round2(i.revenue)
                };
            });

        const categoryTotals = new Map();
        curItems.forEach((i) => {
            const p = productMap.get(String(i._id));
            const name = p?.category?.category_name || "Uncategorized";
            const entry = categoryTotals.get(name) || { name, quantity: 0, revenue: 0 };
            entry.quantity += i.quantity;
            entry.revenue += i.revenue;
            categoryTotals.set(name, entry);
        });
        const topCategories = [...categoryTotals.values()]
            .sort((a, b) => b.revenue - a.revenue)
            .slice(0, 5)
            .map((c) => ({ name: c.name, quantity: c.quantity, revenue: round2(c.revenue) }));

        // Top customers (walk-in sales ka customer nahi hota, wo skip)
        const customerTotals = new Map();
        curSales.forEach((s) => {
            if (!s.customer) return;
            const key = String(s.customer);
            const entry = customerTotals.get(key) || { customer_id: key, orders: 0, total: 0 };
            entry.orders += 1;
            entry.total += s.final_amount || 0;
            customerTotals.set(key, entry);
        });
        const topCustomersRaw = [...customerTotals.values()].sort((a, b) => b.total - a.total).slice(0, 5);
        const customerDocs = topCustomersRaw.length
            ? await Customer.find({ _id: { $in: topCustomersRaw.map((c) => c.customer_id) } })
                  .select("customer_name")
                  .lean()
            : [];
        const customerNames = new Map(customerDocs.map((c) => [String(c._id), c.customer_name]));
        const topCustomers = topCustomersRaw.map((c) => ({
            customer_id: c.customer_id,
            name: customerNames.get(c.customer_id) || "Unknown",
            orders: c.orders,
            total: round2(c.total)
        }));

        // Inventory, logon ki counts, low stock list, recent sales
        const [
            productCount,
            customerCount,
            supplierCount,
            outOfStockCount,
            lowStockCount,
            lowStockProducts,
            stockAgg,
            recentSales
        ] = await Promise.all([
            Product.countDocuments({ company: companyId, isActive: true }),
            Customer.countDocuments({ company: companyId, isActive: true }),
            Supplier.countDocuments({ company: companyId, isActive: true }),
            Product.countDocuments({ company: companyId, isActive: true, stock_quantity: 0 }),
            Product.countDocuments(lowStockFilter(companyId)),
            Product.find(lowStockFilter(companyId))
                .select("product_name stock_quantity low_stock_alert sku")
                .sort({ stock_quantity: 1 })
                .limit(8)
                .lean(),
            Product.aggregate([
                { $match: { company: companyId, isActive: true } },
                {
                    $group: {
                        _id: null,
                        value: { $sum: { $multiply: ["$stock_quantity", "$original_price"] } },
                        units: { $sum: "$stock_quantity" }
                    }
                }
            ]),
            Sale.find({ company: companyId })
                .sort({ createdAt: -1 })
                .limit(6)
                .select("final_amount status payment_method createdAt customer soldBy")
                .populate("customer", "customer_name")
                .populate("soldBy", "name")
                .lean()
        ]);

        const todaySales = salesDocs.filter((s) => s.createdAt >= todayStart);

        const metric = (cur, prev) => ({ value: round2(cur), change: pctChange(cur, prev) });

        return res.status(200).json({
            success: true,
            range,
            generated_at: now.toISOString(),
            cards: {
                total_sales: metric(total(curSales, "final_amount"), total(prevSales, "final_amount")),
                total_purchases: metric(
                    total(curPurchases, "total_amount"),
                    total(prevPurchases, "total_amount")
                ),
                cancelled_sales: metric(
                    total(curCancelled, "final_amount"),
                    total(prevCancelled, "final_amount")
                ),
                orders: metric(curSales.length, prevSales.length),
                profit: metric(profitOf(curItems, curSales), profitOf(prevItems, prevSales))
            },
            today: {
                orders: todaySales.length,
                revenue: round2(total(todaySales, "final_amount"))
            },
            inventory: {
                products: productCount,
                low_stock: lowStockCount,
                out_of_stock: outOfStockCount,
                stock_value: round2(stockAgg[0]?.value),
                stock_units: stockAgg[0]?.units || 0
            },
            people: { customers: customerCount, suppliers: supplierCount },
            chart: buckets.map((b) => ({
                label: b.label,
                sales: round2(b.sales),
                purchases: round2(b.purchases)
            })),
            top_products: topProducts,
            low_stock_products: lowStockProducts,
            recent_sales: recentSales,
            top_customers: topCustomers,
            top_categories: topCategories
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// GET /api/dashboard/alerts  (topbar ki bell ke liye halka endpoint)
// =======================
export const getDashboardAlerts = async (req, res) => {
    try {
        if (!req.user.company) {
            return res.status(400).json({
                success: false,
                message: "Please create a company first"
            });
        }

        const companyId = new mongoose.Types.ObjectId(String(req.user.company));

        const [lowStockCount, outOfStockCount, lowStockProducts] = await Promise.all([
            Product.countDocuments(lowStockFilter(companyId)),
            Product.countDocuments({ company: companyId, isActive: true, stock_quantity: 0 }),
            Product.find(lowStockFilter(companyId))
                .select("product_name stock_quantity low_stock_alert sku")
                .sort({ stock_quantity: 1 })
                .limit(8)
                .lean()
        ]);

        return res.status(200).json({
            success: true,
            low_stock_count: lowStockCount,
            out_of_stock_count: outOfStockCount,
            low_stock_products: lowStockProducts
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};