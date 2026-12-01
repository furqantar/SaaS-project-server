import mongoose from "mongoose";

const purchaseSchema = new mongoose.Schema(
    {
        supplier: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Supplier",
            required: true
        },

        // Kul amount — items ke total se calculate hoga (controller mein)
        total_amount: {
            type: Number,
            required: true,
            min: 0
        },

        status: {
            type: String,
            enum: ["pending", "received", "cancelled"],
            default: "pending"
            // pending -> abhi order kiya hai, stock nahi badha
            // received -> maal aa gaya, stock update ho chuka hai
            // cancelled -> order cancel ho gaya
        },

        purchase_date: {
            type: Date,
            default: Date.now
        },

        notes: {
            type: String,
            trim: true
        },

        // Multi-tenancy
        company: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Company",
            required: true
        },

        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        }
    },
    {
        timestamps: true
    }
);

const Purchase = mongoose.model("Purchase", purchaseSchema);

export default Purchase;