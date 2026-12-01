import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    getSaleItems,
    getSaleItemById
} from "../controllers/saleItem.controllers.js";

const router = express.Router();

router.get("/", protect, checkRole("owner", "manager", "cashier"), getSaleItems);
router.get("/:id", protect, checkRole("owner", "manager", "cashier"), getSaleItemById);

export default router;