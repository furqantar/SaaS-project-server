import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import { getMyCompany } from "../controllers/company.controllers.js";
import { getAllCompanies } from "../controllers/platform.controllers.js";

const router = express.Router();

// Ab company sirf approval workflow se banti hai (companyRequest routes),
// ye route sirf apni company dekhne ke liye hai.
router.get("/me", protect, getMyCompany);

// Platform Owner / Super Admin — saari companies (search, status filter, pagination)
router.get("/all", protect, checkRole("platform-owner", "super-admin"), getAllCompanies);

export default router;