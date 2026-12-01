import mongoose from "mongoose";

const companySchema = new mongoose.Schema(
    {
        company_name: {
            type: String,
            required: true,
            trim: true
        },

        business_name: {
            type: String,
            required: true,
            trim: true
        },

        email: {
            type: String,
            required: true,
            trim: true
        },

        phone: {
            type: String,
            required: true,
            trim: true
        },

        // Subscription — Super Admin assign karta hai company banate waqt
        plan: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "SubscriptionPlan",
            required: true
        },

        plan_expiry: {
            type: Date,
            required: true
        },

        owner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        createdBySuperAdmin: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        // WhatsApp pe AI ka display naam — jab customer/staff message kare to
        // ye naam dikhega, sirf phone number nahi. Owner apni marzi se badal sakta hai.
        bot_name: {
            type: String,
            trim: true,
            default: "AI Copilot"
        }
    },
    {
        timestamps: true
    }
);

const Company = mongoose.model("Company", companySchema);

export default Company;