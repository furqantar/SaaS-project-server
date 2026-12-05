import mongoose from "mongoose";
import Sale from "../models/sale.models.js";
import SaleItem from "../models/saleItem.models.js";
import Product from "../models/product.models.js";
import Customer from "../models/customer.models.js";

// =======================
// Helpers
// =======================

const MAX_ITEMS = 100;
const PAYMENT_METHODS = ["cash", "card", "online"];

const noCompany = (res) =>
    res.status(400).json({
        success: false,
        message: "Please create a company first"
    });

const notFound = (res) =>
    res.status(404).json({
        success: false,
        message: "Sale not found"
    });

const round2 = (n) => Math.round(n * 100) / 100;

const finalPriceOf = (p) => round2(p.original_price * (1 - (p.discount_percentage || 0) / 100));

// Stock wapis daal do (rollback ya cancel ke liye)
const restoreStock = async (items, company) => {
    if (!items.length) return;
    await Product.bulkWrite(
        items.map((i) => ({
            updateOne: {
                filter: { _id: i.product, company },
                update: { $inc: { stock_quantity: i.quantity } }
            }
        }))
    );
};

// =======================
// CREATE SALE (checkout)
// =======================
// body: {
//   customer: "id" (optional — walk-in ke liye khali chhod do),
//   extra_discount: 0 (optional, rupees mein),
//   payment_method: "cash" | "card" | "online",
//   items: [{ product: "id", quantity: 2 }, ...]
// }
export const createSale = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const { customer, items } = req.body;
        const payment_method = req.body.payment_method || "cash";
        const extra_discount = req.body.extra_discount === undefined || req.body.extra_discount === "" ? 0 : Number(req.body.extra_discount);

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: "Bill mein kam se kam ek item hona chahiye" });
        }
        if (items.length > MAX_ITEMS) {
            return res.status(400).json({ success: false, message: `Ek bill mein ${MAX_ITEMS} se zyada items nahi ho sakte` });
        }
        if (!PAYMENT_METHODS.includes(payment_method)) {
            return res.status(400).json({ success: false, message: "Payment method sahi nahi hai" });
        }
        if (!Number.isFinite(extra_discount) || extra_discount < 0) {
            return res.status(400).json({ success: false, message: "Discount 0 ya zyada hona chahiye" });
        }

        // Customer (optional) isi company ka ho
        if (customer) {
            if (!mongoose.isValidObjectId(customer)) {
                return res.status(404).json({ success: false, message: "Customer not found in your company" });
            }
            const ok = await Customer.exists({ _id: customer, company: req.user.company });
            if (!ok) return res.status(404).json({ success: false, message: "Customer not found in your company" });
        }

        // Items check + ek hi product do dafa ho to jor do
        const qtyMap = new Map();
        for (const item of items) {
            const product = item?.product;
            const quantity = Number(item?.quantity);
            if (!product || !mongoose.isValidObjectId(product)) {
                return res.status(400).json({ success: false, message: "Har item mein product hona chahiye" });
            }
            if (!Number.isInteger(quantity) || quantity < 1) {
                return res.status(400).json({ success: false, message: "Quantity 1 ya zyada (poora number) honi chahiye" });
            }
            qtyMap.set(String(product), (qtyMap.get(String(product)) || 0) + quantity);
        }

        const productIds = [...qtyMap.keys()];
        const products = await Product.find({
            _id: { $in: productIds },
            company: req.user.company,
            isActive: true
        });

        if (products.length !== productIds.length) {
            return res.status(404).json({ success: false, message: "Koi product nahi mila (shayad delete ho chuka hai)" });
        }

        // Price server khud lagata hai — client ki price pe bharosa nahi
        const validatedItems = products.map((p) => {
            const quantity = qtyMap.get(String(p._id));
            const unit_price = finalPriceOf(p);
            return { product: p._id, name: p.product_name, quantity, unit_price, subtotal: round2(unit_price * quantity) };
        });

        const total_amount = round2(validatedItems.reduce((s, i) => s + i.subtotal, 0));
        if (extra_discount > total_amount) {
            return res.status(400).json({ success: false, message: "Discount bill se zyada nahi ho sakta" });
        }
        const final_amount = round2(total_amount - extra_discount);

        // Stock atomic tareeqe se kam karo — sirf tab jab itna stock maujood ho.
        // Do cashier ek saath aakhri piece bechein to sirf ek ka bill banega.
        const taken = [];
        for (const item of validatedItems) {
            const updated = await Product.findOneAndUpdate(
                { _id: item.product, company: req.user.company, isActive: true, stock_quantity: { $gte: item.quantity } },
                { $inc: { stock_quantity: -item.quantity } },
                { new: true }
            );

            if (!updated) {
                await restoreStock(taken, req.user.company);
                const current = await Product.findById(item.product).select("stock_quantity");
                return res.status(400).json({
                    success: false,
                    message: `${item.name} ka itna stock nahi hai. Maujood: ${current?.stock_quantity ?? 0}`
                });
            }
            taken.push(item);
        }

        let sale;
        try {
            sale = await Sale.create({
                customer: customer || undefined,
                total_amount,
                extra_discount,
                final_amount,
                payment_method,
                company: req.user.company,
                soldBy: req.user._id
            });

            await SaleItem.insertMany(
                validatedItems.map((i) => ({
                    sale: sale._id,
                    product: i.product,
                    quantity: i.quantity,
                    unit_price: i.unit_price,
                    subtotal: i.subtotal,
                    company: req.user.company
                }))
            );
        } catch (err) {
            // Bill save na ho to stock wapis aur adhoora bill hata do
            await restoreStock(taken, req.user.company);
            if (sale) await Sale.deleteOne({ _id: sale._id });
            throw err;
        }

        const full = await Sale.findById(sale._id).populate("customer", "customer_name phone").populate("soldBy", "name");
        const saleItems = await SaleItem.find({ sale: sale._id }).populate("product", "product_name sku");

        return res.status(201).json({
            success: true,
            message: "Sale completed successfully",
            sale: full,
            items: saleItems
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// GET ALL SALES (items ki ginti ke saath)
// =======================
export const getSales = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const companyId = new mongoose.Types.ObjectId(req.user.company);

        const sales = await Sale.find({ company: companyId })
            .populate("customer", "customer_name phone")
            .populate("soldBy", "name")
            .sort({ createdAt: -1 })
            .limit(500)
            .lean();

        const ids = sales.map((s) => s._id);
        const counts = ids.length
            ? await SaleItem.aggregate([
                  { $match: { company: companyId, sale: { $in: ids } } },
                  { $group: { _id: "$sale", item_count: { $sum: 1 }, total_units: { $sum: "$quantity" } } }
              ])
            : [];
        const map = new Map(counts.map((c) => [String(c._id), c]));

        const result = sales.map((s) => ({
            ...s,
            item_count: map.get(String(s._id))?.item_count || 0,
            total_units: map.get(String(s._id))?.total_units || 0
        }));

        return res.status(200).json({
            success: true,
            count: result.length,
            sales: result
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// GET SINGLE SALE (with items — receipt jaisa)
// =======================
export const getSaleById = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const sale = await Sale.findOne({
            _id: req.params.id,
            company: req.user.company
        })
            .populate("customer", "customer_name phone")
            .populate("soldBy", "name");

        if (!sale) return notFound(res);

        const items = await SaleItem.find({ sale: sale._id, company: req.user.company }).populate("product", "product_name sku");

        return res.status(200).json({
            success: true,
            sale,
            items
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// CANCEL SALE (stock wapis add hota hai)
// =======================
export const cancelSale = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        // Atomic: do dafa cancel se stock double wapis na aaye
        const sale = await Sale.findOneAndUpdate(
            { _id: req.params.id, company: req.user.company, status: "completed" },
            { status: "cancelled" },
            { new: true }
        );

        if (!sale) {
            const exists = await Sale.exists({ _id: req.params.id, company: req.user.company });
            if (!exists) return notFound(res);
            return res.status(400).json({ success: false, message: "Yeh sale pehle hi cancel ho chuki hai" });
        }

        const items = await SaleItem.find({ sale: sale._id, company: req.user.company });

        try {
            await restoreStock(items, req.user.company);
        } catch (err) {
            await Sale.updateOne({ _id: sale._id }, { status: "completed" });
            throw err;
        }

        return res.status(200).json({
            success: true,
            message: "Sale cancel ho gayi, stock wapis aa gaya",
            sale
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};