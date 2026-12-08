import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true
        },

        email: {
            type: String,
            required: true,
            trim: true,
            unique: true,
            lowercase: true
        },

        password: {
            type: String,
            required: true,
            minlength: 6,
            select: false
        },

        // Google se aane walon ka phone shuru mein nahi hota — baad mein add kar sakte hain
        phone: {
            type: String,
            required: function () {
                return !this.googleId;
            },
            unique: true,
            sparse: true,
            trim: true,
            minlength: 11
        },

        // Google se login karne walon ki Google ID
        googleId: {
            type: String,
            unique: true,
            sparse: true
        },

        // WhatsApp se aane wale messages ko is user (aur uski company) se
        // match karne ke liye — format: "923001234567@s.whatsapp.net"
        whatsapp_id: {
            type: String,
            trim: true,
            unique: true,
            sparse: true // khali honay pe unique constraint na lage
        },

        role: {
            type: String,
            enum: [
                "platform-owner",  // Sabse bada boss — poora platform, koi company nahi
                "super-admin",     // Platform-owner ke neeche — companies create karta hai
                "owner",           // Company (tenant) ka malik
                "manager",
                "cashier",
                "helper",
                "floor-helper"
            ],
            required: true
        },

        // Platform Owner kisi ka access band kar sake (false = login nahi ho sakta)
        isActive: {
            type: Boolean,
            default: true
        },

        // platform-owner, super-admin, aur owner (jab tak company assign na ho) —
        // in teeno ko company zaroori nahi. Baaki sab roles ke liye company zaroori hai.
        company: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Company",
            required: function () {
                return !["owner", "platform-owner", "super-admin"].includes(this.role);
            }
        }
    },
    {
        timestamps: true
    }
);

const User = mongoose.model("User", userSchema);

// Phone ka purana index (sparse ke baghair) hata ke naya lagao — warna do Google users
// (jin ka phone nahi) duplicate error denge. Har start pe chale to bhi koi nuksan nahi.
User.syncIndexes()
    .then(() => console.log("✅ User indexes synced"))
    .catch((err) => console.error("❌ User index sync error:", err.message));

export default User;