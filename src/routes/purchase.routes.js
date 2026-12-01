import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    createPurchase,
    receivePurchase,
    cancelPurchase,
    getPurchases,
    getPurchaseById
} from "../controllers/purchase.controllers.js";

const router = express.Router();

// Owner, Manager, Helper — restocking ka kaam
router.post("/create", protect, checkRole("owner", "manager", "helper"), createPurchase);
router.patch("/:id/receive", protect, checkRole("owner", "manager", "helper"), receivePurchase);
router.patch("/:id/cancel", protect, checkRole("owner", "manager"), cancelPurchase);

router.get("/", protect, checkRole("owner", "manager", "helper"), getPurchases);
router.get("/:id", protect, checkRole("owner", "manager", "helper"), getPurchaseById);

export default router;