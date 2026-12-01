import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    createCustomer,
    getCustomers,
    getCustomerById,
    updateCustomer,
    deleteCustomer
} from "../controllers/customer.controllers.js";

const router = express.Router();

// Cashier bhi customer add kar sakta hai (billing ke waqt naya customer bante rehte hain)
router.post("/create", protect, checkRole("owner", "manager", "cashier"), createCustomer);
router.get("/", protect, checkRole("owner", "manager", "cashier"), getCustomers);
router.get("/:id", protect, checkRole("owner", "manager", "cashier"), getCustomerById);

// Update/Delete sirf owner/manager
router.put("/:id", protect, checkRole("owner", "manager"), updateCustomer);
router.delete("/:id", protect, checkRole("owner", "manager"), deleteCustomer);

export default router;