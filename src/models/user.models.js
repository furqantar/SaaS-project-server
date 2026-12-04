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

        phone: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            minlength: 11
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

export default User;