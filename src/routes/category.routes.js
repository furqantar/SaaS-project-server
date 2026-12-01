import express from "express";

import {
    createCategory,
    getCategories,
    getCategoryById,
    updateCategory,
    deleteCategory
} from "../controllers/category.controllers.js";

import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();


// =======================
// CATEGORY ROUTES
// =======================

// Create category
router.post("/create", protect, createCategory);

// Get all categories
router.get("/", protect, getCategories);

// Get single category
router.get("/:id", protect, getCategoryById);

// Update category
router.put("/:id", protect, updateCategory);

// Delete category
router.delete("/:id", protect, deleteCategory);


export default router;