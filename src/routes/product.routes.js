import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    createProduct,
    getProducts,
    getProductById,
    updateProduct,
    updateStock,
    locateProduct,
    deleteProduct
} from "../controllers/product.controllers.js";

const router = express.Router();

// Owner, Manager, Helper — inventory data-entry ka kaam
router.post("/create", protect, checkRole("owner", "manager", "helper"), createProduct);

// Floor Helper ke liye special "locate" route — sirf naam + location
// NOTE: ye route "/:id" se pehle hona chahiye warna Express "locate" ko id samajh lega
router.get("/locate", protect, checkRole("owner", "manager", "floor-helper"), locateProduct);

// Full list/detail — Owner, Manager, Helper, Cashier (cashier ko price chahiye billing ke liye)
router.get("/", protect, checkRole("owner", "manager", "helper", "cashier"), getProducts);
router.get("/:id", protect, checkRole("owner", "manager", "helper", "cashier"), getProductById);

// Update/Delete — Owner, Manager, Helper (Helper data-entry hai, edit bhi kar sakta hai)
router.put("/:id", protect, checkRole("owner", "manager", "helper"), updateProduct);
router.patch("/:id/stock", protect, checkRole("owner", "manager", "helper"), updateStock);
router.delete("/:id", protect, checkRole("owner", "manager", "helper"), deleteProduct);

export default router;