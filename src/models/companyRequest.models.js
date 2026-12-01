import mongoose from "mongoose";

const companyRequestSchema = new mongoose.Schema(
    {
        // Jo user company chahta hai (isi ka role "owner" hai, lekin company null hai abhi)
        requestedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        // Company details jo user request ke waqt bhejega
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

        // Konsa plan chahiye — user select karega (Super Admin badal bhi sakta hai)
        requested_plan: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "SubscriptionPlan",
            required: true
        },

        status: {
            type: String,
            enum: [
                "pending_owner_approval",   // abhi Owner ke pass hai
                "approved_by_owner",         // Owner ne haan kar di, ab Super Admin ke pass
                "rejected_by_owner",         // Owner ne mana kar diya
                "company_created"            // Super Admin ne company bana di, kaam khatam
            ],
            default: "pending_owner_approval"
        },

        ownerActionBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        },

        ownerActionAt: Date,

        superAdminActionBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        },

        superAdminActionAt: Date,

        // Jab company ban jaye, uska reference yahan save ho jayega
        createdCompany: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Company"
        },

        rejection_reason: {
            type: String,
            trim: true
        }
    },
    {
        timestamps: true
    }
);

const CompanyRequest = mongoose.model("CompanyRequest", companyRequestSchema);

export default CompanyRequest;