import mongoose from "mongoose";

// Har user ke liye alag notification (bell icon mein dikhti hai)
const notificationSchema = new mongoose.Schema(
    {
        recipient: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },

        type: {
            type: String,
            enum: [
                "request_submitted", // Super Admin ko: naya company request aaya
                "request_forwarded", // Platform Owner ko: Super Admin ne review kar ke bheji
                "request_approved", // Super Admin + Owner ko: Platform Owner ne haan kar di
                "request_rejected", // Owner ko: request reject ho gayi
                "company_created", // Owner + Platform Owner ko: company ban gayi
                "general"
            ],
            default: "general"
        },

        title: {
            type: String,
            required: true,
            trim: true
        },

        message: {
            type: String,
            trim: true
        },

        // Click karne pe kis page pe jana hai (frontend route), jaise "/dashboard"
        link: {
            type: String,
            trim: true
        },

        read: {
            type: Boolean,
            default: false
        }
    },
    {
        timestamps: true
    }
);

notificationSchema.index({ recipient: 1, createdAt: -1 });

const Notification =
    mongoose.models.Notification || mongoose.model("Notification", notificationSchema);

export default Notification;