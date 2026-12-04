import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { checkRole } from "../middleware/role.middleware.js";
import {
    getSuperAdmins,
    createSuperAdmin,
    setSuperAdminAccess,
    resetSuperAdminPassword,
    deleteSuperAdmin
} from "../controllers/admin.controllers.js";

const router = express.Router();

// Saare routes sirf Platform Owner ke liye
router.use(protect, checkRole("platform-owner"));

router.get("/", getSuperAdmins);
router.post("/", createSuperAdmin);
router.patch("/:id/access", setSuperAdminAccess);
router.patch("/:id/password", resetSuperAdminPassword);
router.delete("/:id", deleteSuperAdmin);

export default router;