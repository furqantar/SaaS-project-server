import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { getMyCompany } from "../controllers/company.controllers.js";

const router = express.Router();

// Ab company sirf approval workflow se banti hai (companyRequest routes),
// ye route sirf apni company dekhne ke liye hai.
router.get("/me", protect, getMyCompany);

export default router;