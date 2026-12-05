import express from "express";

import {
    createCategory,
    getCategories,
    getCategoryById,
    updateCategory,
    deleteCategory
} from "../controllers/category.controllers.js";

import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";

const router = express.Router();

// Dekhna: company ka har member (products banate waqt dropdown mein chahiye)
router.get("/", protect, getCategories);
router.get("/:id", protect, getCategoryById);

// Banana / badalna / delete: sirf owner aur manager
router.post("/create", protect, checkRole("owner", "manager"), createCategory);
router.put("/:id", protect, checkRole("owner", "manager"), updateCategory);
router.delete("/:id", protect, checkRole("owner", "manager"), deleteCategory);

export default router;