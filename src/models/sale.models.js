import mongoose from "mongoose";

const saleSchema = new mongoose.Schema(
    {
        // Optional — walk-in customer ke liye khali chhod sakte hain
        customer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Customer",
            required: false
        },

        total_amount: {
            type: Number,
            required: true,
            min: 0
        },

        // Extra manual discount jo cashier checkout pe de sakta hai (product ke fixed discount se alag)
        extra_discount: {
            type: Number,
            default: 0,
            min: 0
        },

        // total_amount - extra_discount
        final_amount: {
            type: Number,
            required: true,
            min: 0
        },

        payment_method: {
            type: String,
            enum: ["cash", "card", "online"],
            default: "cash"
        },

        status: {
            type: String,
            enum: ["completed", "cancelled"],
            default: "completed"
            // Sale turant "completed" hoti hai — Purchase ki tarah "pending" state nahi hoti
            // kyunki payment turant li jati hai counter par
        },

        // Multi-tenancy
        company: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Company",
            required: true
        },

        soldBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        }
    },
    {
        timestamps: true
    }
);

const Sale = mongoose.model("Sale", saleSchema);

export default Sale;