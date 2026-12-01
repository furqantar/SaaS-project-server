import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    requestCompany,
    getPendingRequestsForOwner,
    ownerApproveRequest,
    ownerRejectRequest,
    getApprovedRequestsForSuperAdmin,
    createCompanyFromRequest
} from "../controllers/companyrequest.controllers.js";

const router = express.Router();

// Naya user (role: owner, company: null) request bhejta hai
router.post("/request", protect, checkRole("owner"), requestCompany);

// Platform Owner ke liye
router.get("/pending", protect, checkRole("platform-owner"), getPendingRequestsForOwner);
router.patch("/:id/owner-approve", protect, checkRole("platform-owner"), ownerApproveRequest);
router.patch("/:id/owner-reject", protect, checkRole("platform-owner"), ownerRejectRequest);

// Super Admin ke liye
router.get("/approved", protect, checkRole("super-admin"), getApprovedRequestsForSuperAdmin);
router.patch("/:id/create-company", protect, checkRole("super-admin"), createCompanyFromRequest);

export default router;