import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    createCustomer,
    getCustomers,
    getCustomerById,
    updateCustomer,
    addCreditEntry,
    deleteCustomer
} from "../controllers/customer.controllers.js";

const router = express.Router();

// Cashier bill banate waqt customer chunta/banata hai
router.post("/create", protect, checkRole("owner", "manager", "cashier"), createCustomer);
router.get("/", protect, checkRole("owner", "manager", "cashier"), getCustomers);
router.get("/:id", protect, checkRole("owner", "manager", "cashier"), getCustomerById);

// Khata (udhaar diya / paise wapis liye)
router.post("/:id/credit", protect, checkRole("owner", "manager", "cashier"), addCreditEntry);

// Edit / delete sirf owner aur manager
router.put("/:id", protect, checkRole("owner", "manager"), updateCustomer);
router.delete("/:id", protect, checkRole("owner", "manager"), deleteCustomer);

export default router;