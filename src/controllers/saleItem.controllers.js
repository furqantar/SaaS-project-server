import SaleItem from "../models/saleItem.models.js";

// =======================
// GET ALL SALE ITEMS
// =======================
// Optional query: ?sale=<saleId>
export const getSaleItems = async (req, res) => {
    try {
        const filter = { company: req.user.company };

        if (req.query.sale) {
            filter.sale = req.query.sale;
        }

        const items = await SaleItem.find(filter)
            .populate("product", "product_name sku")
            .populate({
                path: "sale",
                select: "customer status createdAt",
                populate: { path: "customer", select: "customer_name" }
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
// GET SINGLE SALE ITEM
// =======================
export const getSaleItemById = async (req, res) => {
    try {
        const item = await SaleItem.findOne({
            _id: req.params.id,
            company: req.user.company
        })
            .populate("product", "product_name sku")
            .populate("sale", "customer status createdAt");

        if (!item) {
            return res.status(404).json({
                success: false,
                message: "Sale item not found"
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