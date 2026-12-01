import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    getPurchaseItems,
    getPurchaseItemById,
    updatePurchaseItem,
    deletePurchaseItem
} from "../controllers/purchaseItem.controllers.js";

const router = express.Router();

// List/detail — Owner, Manager, Helper
router.get("/", protect, checkRole("owner", "manager", "helper"), getPurchaseItems);
router.get("/:id", protect, checkRole("owner", "manager", "helper"), getPurchaseItemById);

// Update/Delete — sirf Owner/Manager (aur sirf jab purchase abhi "pending" ho)
router.put("/:id", protect, checkRole("owner", "manager"), updatePurchaseItem);
router.delete("/:id", protect, checkRole("owner", "manager"), deletePurchaseItem);

export default router;