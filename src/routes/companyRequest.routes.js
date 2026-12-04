import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    requestCompany,
    getMyRequest,
    getAllRequests,
    forwardToPlatformOwner,
    superAdminReject,
    getPendingRequestsForOwner,
    ownerApproveRequest,
    ownerRejectRequest,
    getApprovedRequestsForSuperAdmin,
    createCompanyFromRequest
} from "../controllers/companyRequest.controllers.js";

const router = express.Router();

// ===== Qadam 1: Owner (dukaan wala) =====
router.post("/request", protect, checkRole("owner"), requestCompany);
router.get("/my", protect, checkRole("owner"), getMyRequest);

// ===== Dono admins: saari requests (status filter ke saath) =====
router.get("/all", protect, checkRole("super-admin", "platform-owner"), getAllRequests);

// ===== Qadam 2: Super Admin review =====
router.patch("/:id/forward", protect, checkRole("super-admin"), forwardToPlatformOwner);
router.patch("/:id/admin-reject", protect, checkRole("super-admin"), superAdminReject);

// ===== Qadam 3: Platform Owner faisla =====
router.get("/pending", protect, checkRole("platform-owner"), getPendingRequestsForOwner);
router.patch("/:id/owner-approve", protect, checkRole("platform-owner"), ownerApproveRequest);
router.patch("/:id/owner-reject", protect, checkRole("platform-owner"), ownerRejectRequest);

// ===== Qadam 4: Super Admin company banata hai =====
router.get("/approved", protect, checkRole("super-admin"), getApprovedRequestsForSuperAdmin);
router.patch("/:id/create-company", protect, checkRole("super-admin"), createCompanyFromRequest);

export default router;