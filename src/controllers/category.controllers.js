import mongoose from "mongoose";
import Category from "../models/category.models.js";
import Product from "../models/product.models.js";

// Category name mein regex ke special characters escape karo (case-insensitive duplicate check ke liye)
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const noCompany = (res) =>
    res.status(400).json({
        success: false,
        message: "Please create a company first"
    });

// Same company mein same naam (chhote/bade huroof ka farq nahi) dobara na bane
const findDuplicate = (name, company, excludeId) => {
    const filter = {
        company,
        category_name: { $regex: `^${escapeRegex(name)}$`, $options: "i" }
    };
    if (excludeId) filter._id = { $ne: excludeId };
    return Category.findOne(filter);
};

// =======================
// CREATE CATEGORY
// =======================

export const createCategory = async (req, res) => {
    try {
        const { category_name, description } = req.body;

        if (!req.user.company) return noCompany(res);

        const name = category_name?.trim();
        if (!name) {
            return res.status(400).json({
                success: false,
                message: "Category name is required"
            });
        }

        if (name.length > 60) {
            return res.status(400).json({
                success: false,
                message: "Category name 60 characters se zyada nahi ho sakta"
            });
        }

        if (await findDuplicate(name, req.user.company)) {
            return res.status(409).json({
                success: false,
                message: "Is naam ki category pehle se maujood hai"
            });
        }

        const category = await Category.create({
            category_name: name,
            description: description?.trim()?.slice(0, 300),
            company: req.user.company
        });

        return res.status(201).json({
            success: true,
            message: "Category created successfully",
            category: { ...category.toObject(), product_count: 0, total_stock: 0, stock_value: 0 }
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// GET ALL CATEGORIES (har category ke products ki ginti aur stock value ke saath)
// =======================

export const getCategories = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const companyId = new mongoose.Types.ObjectId(req.user.company);

        const [categories, stats] = await Promise.all([
            Category.find({ company: companyId }).sort({ createdAt: -1 }).lean(),
            Product.aggregate([
              { $match: { company: companyId, isActive: true } },
                {
                    $group: {
                        _id: "$category",
                        product_count: { $sum: 1 },
                        total_stock: { $sum: { $ifNull: ["$stock_quantity", 0] } },
                        stock_value: {
                            $sum: {
                                $multiply: [
                                    { $ifNull: ["$stock_quantity", 0] },
                                    { $ifNull: ["$original_price", 0] }
                                ]
                            }
                        }
                    }
                }
            ])
        ]);

        const statMap = new Map(stats.map((s) => [String(s._id), s]));

        const result = categories.map((c) => {
            const s = statMap.get(String(c._id));
            return {
                ...c,
                product_count: s?.product_count || 0,
                total_stock: s?.total_stock || 0,
                stock_value: s?.stock_value || 0
            };
        });

        return res.status(200).json({
            success: true,
            count: result.length,
            categories: result
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// GET SINGLE CATEGORY
// =======================

export const getCategoryById = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(404).json({ success: false, message: "Category not found" });
        }

        const category = await Category.findOne({
            _id: req.params.id,
            company: req.user.company
        });

        if (!category) {
            return res.status(404).json({
                success: false,
                message: "Category not found"
            });
        }

             const product_count = await Product.countDocuments({
            category: category._id,
            company: req.user.company,
            isActive: true
        });
        return res.status(200).json({
            success: true,
            category: { ...category.toObject(), product_count }
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// UPDATE CATEGORY
// =======================

export const updateCategory = async (req, res) => {
    try {
        const { category_name, description } = req.body;

        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(404).json({ success: false, message: "Category not found" });
        }

        const category = await Category.findOne({
            _id: req.params.id,
            company: req.user.company
        });

        if (!category) {
            return res.status(404).json({
                success: false,
                message: "Category not found"
            });
        }

        if (category_name !== undefined) {
            const name = String(category_name).trim();
            if (!name) {
                return res.status(400).json({ success: false, message: "Category name khali nahi ho sakta" });
            }
            if (name.length > 60) {
                return res.status(400).json({
                    success: false,
                    message: "Category name 60 characters se zyada nahi ho sakta"
                });
            }
            if (await findDuplicate(name, req.user.company, category._id)) {
                return res.status(409).json({
                    success: false,
                    message: "Is naam ki category pehle se maujood hai"
                });
            }
            category.category_name = name;
        }

        if (description !== undefined) {
            category.description = String(description || "").trim().slice(0, 300);
        }

        await category.save();

        return res.status(200).json({
            success: true,
            message: "Category updated successfully",
            category
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// DELETE CATEGORY (agar is mein products hain to delete nahi hogi)
// =======================

export const deleteCategory = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(404).json({ success: false, message: "Category not found" });
        }

             const productCount = await Product.countDocuments({
            category: req.params.id,
            company: req.user.company,
            isActive: true
        });
        if (productCount > 0) {
            return res.status(409).json({
                success: false,
                message: `Is category mein ${productCount} product(s) hain. Pehle unki category badlein, phir delete karein.`
            });
        }

        const category = await Category.findOneAndDelete({
            _id: req.params.id,
            company: req.user.company
        });

        if (!category) {
            return res.status(404).json({
                success: false,
                message: "Category not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Category deleted successfully"
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};