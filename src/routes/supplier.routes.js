import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    createSupplier,
    getSuppliers,
    getSupplierById,
    updateSupplier,
    deleteSupplier
} from "../controllers/supplier.controllers.js";

const router = express.Router();

// Sirf owner/manager suppliers manage kar sakte hain
router.post("/create", protect, checkRole("owner", "manager"), createSupplier);
router.get("/", protect, checkRole("owner", "manager", "helper"), getSuppliers);
router.get("/:id", protect, checkRole("owner", "manager", "helper"), getSupplierById);
router.put("/:id", protect, checkRole("owner", "manager"), updateSupplier);
router.delete("/:id", protect, checkRole("owner", "manager"), deleteSupplier);

export default router;