import mongoose from "mongoose";

// Owner plan renew / upgrade ki darkhwast deta hai — Super Admin process karta hai
const renewalRequestSchema = new mongoose.Schema(
    {
        company: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Company",
            required: true
        },

        // Kaunsa plan chahiye (wahi ya naya)
        plan: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "SubscriptionPlan",
            required: true
        },

        type: {
            type: String,
            enum: ["renewal", "upgrade", "downgrade"],
            default: "renewal"
        },

        note: {
            type: String,
            trim: true,
            maxlength: 500
        },

        status: {
            type: String,
            enum: ["pending", "completed", "cancelled"],
            default: "pending"
        },

        requestedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        }
    },
    {
        timestamps: true
    }
);

renewalRequestSchema.index({ company: 1, status: 1 });

const RenewalRequest = mongoose.model("RenewalRequest", renewalRequestSchema);

export default RenewalRequest;