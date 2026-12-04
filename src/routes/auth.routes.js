import express from "express";

import {
    signup,
    login,
    logout,
    setupPlatformOwner
} from "../controllers/auth.controllers.js";

const router = express.Router();

router.post("/signup", signup);

router.post("/login", login);

router.post("/logout", logout);

// Platform Owner ka signup — sirf ek dafa, .env ki PLATFORM_SETUP_KEY ke saath
router.post("/setup-platform-owner", setupPlatformOwner);

export default router;