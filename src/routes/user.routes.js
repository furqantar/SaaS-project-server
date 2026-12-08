import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { linkWhatsApp } from "../controllers/user.controllers.js";

const router = express.Router();

router.get("/me", protect, (req, res) => {
    res.status(200).json({
        success: true,
        user: req.user
    });
});

router.patch("/link-whatsapp", protect, linkWhatsApp);

export default router;