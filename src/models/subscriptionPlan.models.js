import mongoose from "mongoose";

const subscriptionPlanSchema = new mongoose.Schema(
    {
        plan_name: {
            type: String,
            required: true,
            trim: true,
            // e.g. "Basic", "Pro", "Enterprise"
        },

        price: {
            type: Number,
            required: true,
            min: 0,
        },

        duration_days: {
            type: Number,
            required: true,
            // e.g. 30 for monthly, 365 for yearly
        },

        // Limits — plan ke hisab se company kitna use kar sakti hai
        max_users: {
            type: Number,
            default: 5,
        },

        max_products: {
            type: Number,
            default: 100,
        },

        features: {
            type: [String],
            default: [],
            // e.g. ["AI Copilot", "WhatsApp Integration"]
        },

        isActive: {
            type: Boolean,
            default: true,
        },
    },
    {
        timestamps: true,
    }
);

// ✅ Prevent OverwriteModelError
const SubscriptionPlan =
    mongoose.models.SubscriptionPlan ||
    mongoose.model("SubscriptionPlan", subscriptionPlanSchema);

export default SubscriptionPlan;