import mongoose from "mongoose";

// =======================================================================
// FLOW (3 qadam):
// 1. Owner (dukaan wala) request + message bhejta hai   -> status: pending_super_admin_review
// 2. Super Admin review karke Platform Owner ko bhejta  -> status: pending_owner_approval
//    (ya wahin reject kar deta hai)                      -> status: rejected_by_super_admin
// 3. Platform Owner "haan" karta hai                    -> status: approved_by_owner
//    (ya reject)                                         -> status: rejected_by_owner
// 4. Super Admin company bana deta hai                  -> status: company_created
// =======================================================================

export const REQUEST_STATUSES = [
    "pending_super_admin_review", // Super Admin ke review ke intezar mein
    "rejected_by_super_admin", // Super Admin ne wahin mana kar diya
    "pending_owner_approval", // Super Admin ne aage bheji, ab Platform Owner ke paas
    "approved_by_owner", // Platform Owner ne haan kar di, ab Super Admin company banayega
    "rejected_by_owner", // Platform Owner ne mana kar diya
    "company_created" // Super Admin ne company bana di, kaam khatam
];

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

        // Owner ka message — apne business ke baare mein, kyun company chahiye, waghera
        message: {
            type: String,
            trim: true,
            maxlength: 1000
        },

        // Konsa plan chahiye — user select karega (Super Admin badal bhi sakta hai)
        requested_plan: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "SubscriptionPlan",
            required: true
        },

        status: {
            type: String,
            enum: REQUEST_STATUSES,
            default: "pending_super_admin_review"
        },

        // Qadam 2: Super Admin ka review
        reviewedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        },

        reviewedAt: Date,

        // Super Admin ka note Platform Owner ke liye (jaise "Details check kar li, theek hai")
        review_note: {
            type: String,
            trim: true,
            maxlength: 500
        },

        // Qadam 3: Platform Owner ka faisla
        ownerActionBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        },

        ownerActionAt: Date,

        // Qadam 4: Super Admin ne company banayi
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

        // Reject ki wajah (Super Admin ya Platform Owner, jis ne bhi kiya)
        rejection_reason: {
            type: String,
            trim: true
        }
    },
    {
        timestamps: true
    }
);

const CompanyRequest =
    mongoose.models.CompanyRequest || mongoose.model("CompanyRequest", companyRequestSchema);

export default CompanyRequest;