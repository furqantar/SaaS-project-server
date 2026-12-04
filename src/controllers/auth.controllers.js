import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import User from "../models/user.models.js";

// =======================
// SIGNUP
// =======================
// NOTE: Public signup se hamesha "owner" hi banega. Manager/Staff sirf
// company ke andar se invite karke banaye jayenge (isliye role field
// signup body se accept nahi ho raha).
export const signup = async (req, res) => {
    try {
        const { name, email, password, phone } = req.body;

        // Required fields
        if (!name || !email || !password || !phone) {
            return res.status(400).json({
                success: false,
                message: "Name, email, password and phone are required"
            });
        }

        // Name validation
        if (name.trim().length < 2) {
            return res.status(400).json({
                success: false,
                message: "Name must be at least 2 characters"
            });
        }

        // Phone validation
        const phoneRegex = /^03\d{9}$/;
        if (!phoneRegex.test(phone.trim())) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid Pakistani phone number"
            });
        }

        // Email validation
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid email address"
            });
        }

        // Password validation
        if (password.length < 6) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 6 characters"
            });
        }

        // Check existing user
        const existingUser = await User.findOne({
            email: email.toLowerCase().trim()
        });

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "User already exists"
            });
        }

        // Hash password
        const hashedPassword = await bcrypt.hash(password, 10);

        // Create user — role hamesha "owner", company baad me create hogi
        const user = await User.create({
            name: name.trim(),
            email: email.toLowerCase().trim(),
            password: hashedPassword,
            phone: phone.trim(),
            role: "owner"
        });

        res.status(201).json({
            success: true,
            message: "Signup successful",
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// LOGIN
// =======================
export const login = async (req, res) => {
    try {
        const { email, password } = req.body;

        // Required fields
        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required"
            });
        }

        // Email validation
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid email address"
            });
        }

        // Find user — password select:false hai isliye explicitly +password lena hoga
        const user = await User.findOne({
            email: email.toLowerCase().trim()
        }).select("+password");

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        // Check password
        const isPasswordCorrect = await bcrypt.compare(
            password,
            user.password
        );

        if (!isPasswordCorrect) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        // Platform Owner ne access band kar diya ho to login nahi
        if (user.isActive === false) {
            return res.status(403).json({
                success: false,
                message: "Your account access has been disabled. Please contact the Platform Owner."
            });
        }

        // Generate JWT — company id bhi token me daal do, baar baar DB call se bachne ke liye
        const token = jwt.sign(
            { id: user._id, company: user.company },
            process.env.JWT_KEY,
            { expiresIn: "7d" }
        );

        // Save token in cookie
        res.cookie("token", token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            maxAge: 7 * 24 * 60 * 60 * 1000
        });

        res.status(200).json({
            success: true,
            message: "Login successful",
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                company: user.company
            }
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// LOGOUT
// =======================
export const logout = async (req, res) => {
    res.clearCookie("token");

    res.status(200).json({
        success: true,
        message: "Logout successful"
    });
};



// =======================
// PLATFORM OWNER SIGNUP (sirf EK dafa, secret key ke saath)
// =======================
// POST /api/auth/setup-platform-owner
// body: { name, email, phone, password, setup_key }
export const setupPlatformOwner = async (req, res) => {
    try {
        const { name, email, phone, password, setup_key } = req.body || {};

        const secret = process.env.PLATFORM_SETUP_KEY;
        if (!secret) {
            return res.status(403).json({
                success: false,
                message: "Setup band hai — server ki .env mein PLATFORM_SETUP_KEY nahi hai"
            });
        }
        if (!setup_key || setup_key !== secret) {
            return res.status(403).json({
                success: false,
                message: "Setup key ghalat hai"
            });
        }

        const existing = await User.findOne({ role: "platform-owner" });
        if (existing) {
            return res.status(409).json({
                success: false,
                message: "Platform Owner pehle se bana hua hai"
            });
        }

        if (!name || !email || !phone || !password) {
            return res.status(400).json({
                success: false,
                message: "Name, email, phone and password are required"
            });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ success: false, message: "Please enter a valid email address" });
        }
        if (!/^03\d{9}$/.test(String(phone).trim())) {
            return res.status(400).json({ success: false, message: "Please enter a valid Pakistani phone number" });
        }
        if (String(password).length < 6) {
            return res.status(400).json({ success: false, message: "Password must be at least 6 characters" });
        }

        const hashedPassword = await bcrypt.hash(String(password), 10);

        const user = await User.create({
            name: name.trim(),
            email: email.toLowerCase().trim(),
            password: hashedPassword,
            phone: String(phone).trim(),
            role: "platform-owner"
        });

        return res.status(201).json({
            success: true,
            message: "Platform Owner ban gaya — ab /api/auth/login se login karein",
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Is email ya phone se pehle hi account bana hua hai"
            });
        }
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};