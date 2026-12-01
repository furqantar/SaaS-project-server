import Category from "../models/category.models.js";

// =======================
// CREATE CATEGORY
// =======================

export const createCategory = async (req, res) => {
    try {
        const { category_name, description } = req.body;

        // Required fields
        if (!category_name) {
            return res.status(400).json({
                success: false,
                message: "Category name is required"
            });
        }

        // Check company
        if (!req.user.company) {
            return res.status(400).json({
                success: false,
                message: "Please create a company first"
            });
        }

        // Check duplicate category in same company
        const existingCategory = await Category.findOne({
            category_name: category_name.trim(),
            company: req.user.company
        });

        if (existingCategory) {
            return res.status(409).json({
                success: false,
                message: "Category already exists"
            });
        }

        // Create category
        const category = await Category.create({
            category_name: category_name.trim(),
            description: description?.trim(),
            company: req.user.company
        });

        return res.status(201).json({
            success: true,
            message: "Category created successfully",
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
// GET ALL CATEGORIES
// =======================

export const getCategories = async (req, res) => {
    try {

        // Check company
        if (!req.user.company) {
            return res.status(400).json({
                success: false,
                message: "Please create a company first"
            });
        }

        const categories = await Category.find({
            company: req.user.company
        }).sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: categories.length,
            categories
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

        return res.status(200).json({
            success: true,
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
// UPDATE CATEGORY
// =======================

export const updateCategory = async (req, res) => {
    try {

        const { category_name, description } = req.body;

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

        if (category_name) {
            category.category_name = category_name.trim();
        }

        if (description !== undefined) {
            category.description = description.trim();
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
// DELETE CATEGORY
// =======================

export const deleteCategory = async (req, res) => {
    try {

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