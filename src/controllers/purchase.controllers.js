import Purchase from "../models/purchase.models.js";
import PurchaseItem from "../models/purchaseItem.models.js";
import Product from "../models/product.models.js";
import Supplier from "../models/supplier.models.js";

// =======================
// CREATE PURCHASE (with items)
// =======================
// body: {
//   supplier: "id",
//   notes: "optional",
//   items: [{ product: "id", quantity: 10, unit_cost: 500 }, ...]
// }
export const createPurchase = async (req, res) => {
    try {
        const { supplier, notes, items } = req.body;

        if (!supplier || !items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Supplier and at least one item are required"
            });
        }

        if (!req.user.company) {
            return res.status(400).json({
                success: false,
                message: "Please create a company first"
            });
        }

        // Supplier isi company ka hona chahiye
        const validSupplier = await Supplier.findOne({
            _id: supplier,
            company: req.user.company
        });

        if (!validSupplier) {
            return res.status(404).json({
                success: false,
                message: "Supplier not found in your company"
            });
        }

        // Har item validate karo aur total nikalo
        let total_amount = 0;
        const validatedItems = [];

        for (const item of items) {
            const { product, quantity, unit_cost } = item;

            if (!product || !quantity || unit_cost === undefined) {
                return res.status(400).json({
                    success: false,
                    message: "Each item needs product, quantity and unit_cost"
                });
            }

            // Product isi company ka hona chahiye
            const validProduct = await Product.findOne({
                _id: product,
                company: req.user.company
            });

            if (!validProduct) {
                return res.status(404).json({
                    success: false,
                    message: `Product not found: ${product}`
                });
            }

            const subtotal = quantity * unit_cost;
            total_amount += subtotal;

            validatedItems.push({ product, quantity, unit_cost, subtotal });
        }

        // Purchase (header) banao
        const purchase = await Purchase.create({
            supplier,
            total_amount,
            notes: notes?.trim(),
            status: "pending",
            company: req.user.company,
            createdBy: req.user.id
        });

        // Purchase items banao (purchase se link karke)
        const purchaseItems = await PurchaseItem.insertMany(
            validatedItems.map(item => ({
                ...item,
                purchase: purchase._id,
                company: req.user.company
            }))
        );

        return res.status(201).json({
            success: true,
            message: "Purchase created successfully (status: pending)",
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
        const purchase = await Purchase.findOne({
            _id: req.params.id,
            company: req.user.company
        });

        if (!purchase) {
            return res.status(404).json({
                success: false,
                message: "Purchase not found"
            });
        }

        if (purchase.status === "received") {
            return res.status(400).json({
                success: false,
                message: "This purchase is already marked as received"
            });
        }

        if (purchase.status === "cancelled") {
            return res.status(400).json({
                success: false,
                message: "This purchase was cancelled, cannot receive"
            });
        }

        // Isi purchase ke saare items lao
        const items = await PurchaseItem.find({ purchase: purchase._id });

        // Har product ka stock badhao
        for (const item of items) {
            await Product.findByIdAndUpdate(item.product, {
                $inc: { stock_quantity: item.quantity }
            });
        }

        purchase.status = "received";
        await purchase.save();

        return res.status(200).json({
            success: true,
            message: "Purchase received — stock updated successfully",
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
// CANCEL PURCHASE
// =======================
export const cancelPurchase = async (req, res) => {
    try {
        const purchase = await Purchase.findOne({
            _id: req.params.id,
            company: req.user.company
        });

        if (!purchase) {
            return res.status(404).json({
                success: false,
                message: "Purchase not found"
            });
        }

        if (purchase.status === "received") {
            return res.status(400).json({
                success: false,
                message: "Cannot cancel — this purchase was already received and stock updated"
            });
        }

        purchase.status = "cancelled";
        await purchase.save();

        return res.status(200).json({
            success: true,
            message: "Purchase cancelled",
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
// GET ALL PURCHASES
// =======================
export const getPurchases = async (req, res) => {
    try {
        const purchases = await Purchase.find({
            company: req.user.company
        })
            .populate("supplier", "supplier_name")
            .populate("createdBy", "name")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: purchases.length,
            purchases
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
        const purchase = await Purchase.findOne({
            _id: req.params.id,
            company: req.user.company
        })
            .populate("supplier", "supplier_name")
            .populate("createdBy", "name");

        if (!purchase) {
            return res.status(404).json({
                success: false,
                message: "Purchase not found"
            });
        }

        const items = await PurchaseItem.find({ purchase: purchase._id })
            .populate("product", "product_name sku");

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