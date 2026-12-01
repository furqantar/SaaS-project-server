// =======================
// RESET PASSWORD SCRIPT — bhoole hue password ko reset karne ke liye
// =======================
// Chalane ka tareeka (server folder ke andar se):
//   node resetPassword.js
//
// Neeche "TARGET_EMAIL" aur "NEW_PASSWORD" apne hisab se badal lo.

import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import bcrypt from "bcrypt";
import User from "./src/models/user.models.js";

const TARGET_EMAIL = "furqan@gmail.com";   // jiska password reset karna hai
const NEW_PASSWORD = "123456";              // naya password (yaad rakh lena)

const resetPassword = async () => {
    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log("MongoDB connected...");

        const hashedPassword = await bcrypt.hash(NEW_PASSWORD, 10);

        const user = await User.findOneAndUpdate(
            { email: TARGET_EMAIL },
            { password: hashedPassword },
            { returnDocument: "after" }
        );

        if (!user) {
            console.log("User not found with email:", TARGET_EMAIL);
        } else {
            console.log("Password reset successfully for:", user.email);
            console.log("New password is:", NEW_PASSWORD);
        }

        process.exit(0);

    } catch (error) {
        console.error("Reset failed:", error.message);
        process.exit(1);
    }
};

resetPassword();