import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    createSale,
    getSales,
    getSaleById,
    cancelSale
} from "../controllers/sale.controllers.js";

const router = express.Router();

// Cashier ka main kaam yehi hai — billing
router.post("/create", protect, checkRole("owner", "manager", "cashier"), createSale);
router.get("/", protect, checkRole("owner", "manager", "cashier"), getSales);
router.get("/:id", protect, checkRole("owner", "manager", "cashier"), getSaleById);

// Cancel sirf owner/manager kar sakein (galti se cashier cancel na kar de)
router.patch("/:id/cancel", protect, checkRole("owner", "manager"), cancelSale);

export default router;