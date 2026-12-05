import mongoose from "mongoose";
import Purchase from "../models/purchase.models.js";
import PurchaseItem from "../models/purchaseItem.models.js";
import Product from "../models/product.models.js";
import Supplier from "../models/supplier.models.js";

// =======================
// Helpers
// =======================

const MAX_ITEMS = 100;

const noCompany = (res) =>
    res.status(400).json({
        success: false,
        message: "Please create a company first"
    });

const notFound = (res) =>
    res.status(404).json({
        success: false,
        message: "Purchase not found"
    });

const round2 = (n) => Math.round(n * 100) / 100;

// Purchase ke items ka stock product mein jama karo (sirf apni company ke products)
const addStock = async (items, company) => {
    if (!items.length) return;
    await Product.bulkWrite(
        items.map((item) => ({
            updateOne: {
                filter: { _id: item.product, company },
                update: { $inc: { stock_quantity: item.quantity } }
            }
        }))
    );
};

// =======================
// CREATE PURCHASE (with items)
// =======================
// body: {
//   supplier: "id",
//   notes: "optional",
//   purchase_date: "2026-12-04" (optional),
//   receive_now: true/false  (true = maal aa gaya, stock abhi badh jaye),
//   items: [{ product: "id", quantity: 10, unit_cost: 500 }, ...]
// }
export const createPurchase = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const { supplier, items } = req.body;
        const receiveNow = req.body.receive_now === true || req.body.receive_now === "true";

        if (!supplier || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Supplier aur kam se kam ek item zaroori hai"
            });
        }

        if (items.length > MAX_ITEMS) {
            return res.status(400).json({
                success: false,
                message: `Ek purchase mein ${MAX_ITEMS} se zyada items nahi ho sakte`
            });
        }

        if (!mongoose.isValidObjectId(supplier)) {
            return res.status(404).json({ success: false, message: "Supplier not found in your company" });
        }

        const validSupplier = await Supplier.exists({
            _id: supplier,
            company: req.user.company,
            isActive: true
        });

        if (!validSupplier) {
            return res.status(404).json({
                success: false,
                message: "Supplier not found in your company"
            });
        }

        // Date (optional) — future ki date nahi chalegi
        let purchase_date = new Date();
        if (req.body.purchase_date) {
            const d = new Date(req.body.purchase_date);
            if (Number.isNaN(d.getTime())) {
                return res.status(400).json({ success: false, message: "Date sahi nahi hai" });
            }
            if (d.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
                return res.status(400).json({ success: false, message: "Aane wale din ki date nahi daal sakte" });
            }
            purchase_date = d;
        }

        // Items check karo. Ek hi product do dafa ho to jor do.
        const merged = new Map();
        for (const item of items) {
            const product = item?.product;
            const quantity = Number(item?.quantity);
            const unit_cost = Number(item?.unit_cost);

            if (!product || !mongoose.isValidObjectId(product)) {
                return res.status(400).json({ success: false, message: "Har item mein product chunein" });
            }
            if (!Number.isInteger(quantity) || quantity < 1) {
                return res.status(400).json({ success: false, message: "Quantity 1 ya zyada (poora number) honi chahiye" });
            }
            if (!Number.isFinite(unit_cost) || unit_cost < 0) {
                return res.status(400).json({ success: false, message: "Unit cost 0 ya zyada honi chahiye" });
            }

            const key = `${product}:${unit_cost}`;
            const prev = merged.get(key);
            merged.set(key, { product, quantity: (prev?.quantity || 0) + quantity, unit_cost });
        }

        const list = [...merged.values()];

        // Saare products isi company ke aur active hon — ek hi query mein
        const productIds = [...new Set(list.map((i) => i.product))];
        const found = await Product.find({
            _id: { $in: productIds },
            company: req.user.company,
            isActive: true
        }).select("_id");

        if (found.length !== productIds.length) {
            return res.status(404).json({
                success: false,
                message: "Koi product aap ki company mein nahi mila (shayad delete ho chuka hai)"
            });
        }

        const validatedItems = list.map((i) => ({ ...i, subtotal: round2(i.quantity * i.unit_cost) }));
        const total_amount = round2(validatedItems.reduce((sum, i) => sum + i.subtotal, 0));

        const purchase = await Purchase.create({
            supplier,
            total_amount,
            notes: req.body.notes ? String(req.body.notes).trim().slice(0, 500) : undefined,
            status: receiveNow ? "received" : "pending",
            purchase_date,
            company: req.user.company,
            createdBy: req.user._id
        });

        let purchaseItems;
        try {
            purchaseItems = await PurchaseItem.insertMany(
                validatedItems.map((item) => ({
                    ...item,
                    purchase: purchase._id,
                    company: req.user.company
                }))
            );
        } catch (err) {
            // Items save na hon to adhoori purchase na rahe
            await Purchase.deleteOne({ _id: purchase._id });
            throw err;
        }

        if (receiveNow) await addStock(validatedItems, req.user.company);

        return res.status(201).json({
            success: true,
            message: receiveNow ? "Purchase save ho gayi, stock badh gaya" : "Purchase order save ho gaya (pending)",
            purchase,
            items: purchaseItems
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// MARK PURCHASE AS RECEIVED (stock update hota hai yahan)
// =======================
export const receivePurchase = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        // Atomic: sirf "pending" ko "received" karo — do dafa click se stock double na ho
        const purchase = await Purchase.findOneAndUpdate(
            { _id: req.params.id, company: req.user.company, status: "pending" },
            { status: "received" },
            { new: true }
        );

        if (!purchase) {
            const existing = await Purchase.findOne({ _id: req.params.id, company: req.user.company }).select("status");
            if (!existing) return notFound(res);
            return res.status(400).json({
                success: false,
                message:
                    existing.status === "received"
                        ? "Yeh purchase pehle hi receive ho chuki hai"
                        : "Yeh purchase cancel ho chuki hai, receive nahi ho sakti"
            });
        }

        const items = await PurchaseItem.find({ purchase: purchase._id, company: req.user.company });

        try {
            await addStock(items, req.user.company);
        } catch (err) {
            // Stock update fail ho to wapas pending kar do
            await Purchase.updateOne({ _id: purchase._id }, { status: "pending" });
            throw err;
        }

        return res.status(200).json({
            success: true,
            message: "Maal receive ho gaya, stock badh gaya",
            purchase
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// CANCEL PURCHASE (sirf pending wali)
// =======================
export const cancelPurchase = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const purchase = await Purchase.findOneAndUpdate(
            { _id: req.params.id, company: req.user.company, status: "pending" },
            { status: "cancelled" },
            { new: true }
        );

        if (!purchase) {
            const existing = await Purchase.findOne({ _id: req.params.id, company: req.user.company }).select("status");
            if (!existing) return notFound(res);
            return res.status(400).json({
                success: false,
                message:
                    existing.status === "received"
                        ? "Yeh purchase receive ho chuki hai aur stock badh chuka hai, cancel nahi ho sakti"
                        : "Yeh purchase pehle hi cancel hai"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Purchase cancel ho gayi",
            purchase
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// GET ALL PURCHASES (har purchase ke items ki ginti ke saath)
// =======================
export const getPurchases = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const companyId = new mongoose.Types.ObjectId(req.user.company);

        const purchases = await Purchase.find({ company: companyId })
            .populate("supplier", "supplier_name phone")
            .populate("createdBy", "name")
            .sort({ purchase_date: -1, createdAt: -1 })
            .limit(500)
            .lean();

        const ids = purchases.map((p) => p._id);
        const counts = ids.length
            ? await PurchaseItem.aggregate([
                  { $match: { company: companyId, purchase: { $in: ids } } },
                  { $group: { _id: "$purchase", item_count: { $sum: 1 }, total_units: { $sum: "$quantity" } } }
              ])
            : [];
        const countMap = new Map(counts.map((c) => [String(c._id), c]));

        const result = purchases.map((p) => ({
            ...p,
            item_count: countMap.get(String(p._id))?.item_count || 0,
            total_units: countMap.get(String(p._id))?.total_units || 0
        }));

        return res.status(200).json({
            success: true,
            count: result.length,
            purchases: result
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// GET SINGLE PURCHASE (with items)
// =======================
export const getPurchaseById = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const purchase = await Purchase.findOne({
            _id: req.params.id,
            company: req.user.company
        })
            .populate("supplier", "supplier_name phone")
            .populate("createdBy", "name");

        if (!purchase) return notFound(res);

        const items = await PurchaseItem.find({ purchase: purchase._id, company: req.user.company }).populate(
            "product",
            "product_name sku stock_quantity"
        );

        return res.status(200).json({
            success: true,
            purchase,
            items
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};