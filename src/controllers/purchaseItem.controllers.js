import PurchaseItem from "../models/purchaseItem.models.js";

// =======================
// GET ALL PURCHASE ITEMS (company ki saari purchases ke saare items)
// =======================
// Optional query: ?purchase=<purchaseId>  -> sirf ek purchase ke items
export const getPurchaseItems = async (req, res) => {
    try {
        const filter = { company: req.user.company };

        // Agar kisi specific purchase ke items chahiye hon
        if (req.query.purchase) {
            filter.purchase = req.query.purchase;
        }

        const items = await PurchaseItem.find(filter)
            .populate("product", "product_name sku")
            .populate({
                path: "purchase",
                select: "supplier status purchase_date",
                populate: { path: "supplier", select: "supplier_name" }
            })
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: items.length,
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
// GET SINGLE PURCHASE ITEM
// =======================
export const getPurchaseItemById = async (req, res) => {
    try {
        const item = await PurchaseItem.findOne({
            _id: req.params.id,
            company: req.user.company
        })
            .populate("product", "product_name sku")
            .populate("purchase", "supplier status purchase_date");

        if (!item) {
            return res.status(404).json({
                success: false,
                message: "Purchase item not found"
            });
        }

        return res.status(200).json({
            success: true,
            item
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// UPDATE PURCHASE ITEM (quantity/unit_cost — sirf jab tak purchase "pending" hai)
// =======================
export const updatePurchaseItem = async (req, res) => {
    try {
        const { quantity, unit_cost } = req.body;

        const item = await PurchaseItem.findOne({
            _id: req.params.id,
            company: req.user.company
        }).populate("purchase");

        if (!item) {
            return res.status(404).json({
                success: false,
                message: "Purchase item not found"
            });
        }

        if (item.purchase.status !== "pending") {
            return res.status(400).json({
                success: false,
                message: "Cannot edit item — purchase is already received or cancelled"
            });
        }

        if (quantity !== undefined) item.quantity = quantity;
        if (unit_cost !== undefined) item.unit_cost = unit_cost;
        item.subtotal = item.quantity * item.unit_cost;

        await item.save();

        return res.status(200).json({
            success: true,
            message: "Purchase item updated successfully",
            item
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// DELETE PURCHASE ITEM (sirf jab tak purchase "pending" hai)
// =======================
export const deletePurchaseItem = async (req, res) => {
    try {
        const item = await PurchaseItem.findOne({
            _id: req.params.id,
            company: req.user.company
        }).populate("purchase");

        if (!item) {
            return res.status(404).json({
                success: false,
                message: "Purchase item not found"
            });
        }

        if (item.purchase.status !== "pending") {
            return res.status(400).json({
                success: false,
                message: "Cannot delete item — purchase is already received or cancelled"
            });
        }

        await PurchaseItem.findByIdAndDelete(item._id);

        return res.status(200).json({
            success: true,
            message: "Purchase item deleted successfully"
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};