import express from "express";

import {
    signup,
    login,
    logout,
    setupPlatformOwner
} from "../controllers/auth.controllers.js";
import { googleAuth } from "../controllers/googleAuth.controllers.js";

const router = express.Router();

router.post("/signup", signup);

router.post("/login", login);

// Google se login / signup (dono ek hi button se)
router.post("/google", googleAuth);

router.post("/logout", logout);

// Platform Owner ka signup — sirf ek dafa, .env ki PLATFORM_SETUP_KEY ke saath
router.post("/setup-platform-owner", setupPlatformOwner);

export default router;