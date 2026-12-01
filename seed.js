// =======================
// SEED SCRIPT — Pehla Platform Owner aur Super Admin banane ke liye
// =======================
// Ye script sirf EK BAAR chalani hai — jab database bilkul naya ho ya
// pehli baar in do special roles ko manually create karna ho.
//
// Chalane ka tareeka (server folder ke andar se):
//   node seed.js
//
// Chalane ke baad is file ko delete ya rename kar sakte ho (dobara chalane
// ki zaroorat nahi hoti — agar dobara chalao to duplicate error aayega
// kyunki email/phone unique hain).

import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import bcrypt from "bcrypt";
import User from "./src/models/user.models.js";

const seed = async () => {
    try {
        await mongoose.connect(process.env.MONGO_URI);
        console.log("MongoDB connected for seeding...");

        // ============ PLATFORM OWNER ============
        const existingOwner = await User.findOne({ role: "platform-owner" });

        if (existingOwner) {
            console.log("Platform Owner already exists, skipping:", existingOwner.email);
        } else {
            const hashedPassword = await bcrypt.hash("ChangeThisPassword123", 10);

            const platformOwner = await User.create({
                name: "Furqan Tariq",              // apna naam daal do
                email: "owner@yourdomain.com",       // apna asal email daal do
                password: hashedPassword,
                phone: "03000000001",                // koi bhi unique number
                role: "platform-owner"
                // company field nahi chahiye — schema mein already optional hai isके liye
            });

            console.log("Platform Owner created:");
            console.log("Email:", platformOwner.email);
            console.log("Password: ChangeThisPassword123  (login ke baad turant badal lena)");
        }

        // ============ SUPER ADMIN ============
        const existingSuperAdmin = await User.findOne({ role: "super-admin" });

        if (existingSuperAdmin) {
            console.log("Super Admin already exists, skipping:", existingSuperAdmin.email);
        } else {
            const hashedPassword = await bcrypt.hash("ChangeThisPassword456", 10);

            const superAdmin = await User.create({
                name: "Super Admin",
                email: "superadmin@yourdomain.com",  // apna asal email daal do
                password: hashedPassword,
                phone: "03000000002",                // alag unique number
                role: "super-admin"
            });

            console.log("Super Admin created:");
            console.log("Email:", superAdmin.email);
            console.log("Password: ChangeThisPassword456  (login ke baad turant badal lena)");
        }

        console.log("Seeding complete.");
        process.exit(0);

    } catch (error) {
        console.error("Seeding failed:", error.message);
        process.exit(1);
    }
};

seed();