import Product from "../models/product.models.js";
import Sale from "../models/sale.models.js";
import SaleItem from "../models/saleItem.models.js";

// Period ke hisab se start date nikalo
function getStartDate(period) {
    const now = new Date();
    if (period === "today") {
        return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    }
    if (period === "week") {
        const d = new Date(now);
        d.setDate(d.getDate() - 7);
        return d;
    }
    if (period === "month") {
        return new Date(now.getFullYear(), now.getMonth(), 1);
    }
    return new Date(0); // "all" — shuru se
}

// =======================
// LOW STOCK PRODUCTS (stock khatam hone wala hai, lekin 0 nahi)
// =======================
export const getLowStockProducts = async (companyId) => {
    const products = await Product.find({
        company: companyId,
        isActive: true,
        stock_quantity: { $gt: 0 },
        $expr: { $lte: ["$stock_quantity", "$low_stock_alert"] }
    }).select("product_name stock_quantity low_stock_alert sku");

    return products;
};

// =======================
// OUT OF STOCK PRODUCTS (bilkul khatam)
// =======================
export const getOutOfStockProducts = async (companyId) => {
    const products = await Product.find({
        company: companyId,
        isActive: true,
        stock_quantity: 0
    }).select("product_name sku");

    return products;
};

// =======================
// SALES SUMMARY (kitni sale hui, kitna revenue)
// =======================
export const getSalesSummary = async (companyId, period = "today") => {
    const startDate = getStartDate(period);

    const sales = await Sale.find({
        company: companyId,
        status: "completed",
        createdAt: { $gte: startDate }
    });

    const total_revenue = sales.reduce((sum, s) => sum + s.final_amount, 0);

    return {
        period,
        total_sales_count: sales.length,
        total_revenue
    };
};

// =======================
// BEST SELLING PRODUCTS
// =======================
export const getBestSellingProducts = async (companyId, period = "month", limit = 5) => {
    const startDate = getStartDate(period);

    const sales = await Sale.find({
        company: companyId,
        status: "completed",
        createdAt: { $gte: startDate }
    }).select("_id");

    const saleIds = sales.map(s => s._id);

    const results = await SaleItem.aggregate([
        { $match: { sale: { $in: saleIds } } },
        {
            $group: {
                _id: "$product",
                total_quantity_sold: { $sum: "$quantity" },
                total_revenue: { $sum: "$subtotal" }
            }
        },
        { $sort: { total_quantity_sold: -1 } },
        { $limit: limit },
        {
            $lookup: {
                from: "products",
                localField: "_id",
                foreignField: "_id",
                as: "product"
            }
        },
        { $unwind: "$product" },
        {
            $project: {
                _id: 0,
                product_name: "$product.product_name",
                total_quantity_sold: 1,
                total_revenue: 1
            }
        }
    ]);

    return results;
};


