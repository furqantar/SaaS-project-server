import mongoose from "mongoose";

// Company Subscription History / Log Model
const companySubscriptionSchema = new mongoose.Schema(
    {
        company: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Company",
            required: true,
        },

        plan: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "SubscriptionPlan",
            required: true,
        },

        start_date: {
            type: Date,
            required: true,
        },

        end_date: {
            type: Date,
            required: true,
        },

        amount_paid: {
            type: Number,
            required: true,
            min: 0,
        },

        type: {
            type: String,
            enum: ["initial", "renewal"],
            required: true,
        },

        processedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
    },
    {
        timestamps: true,
    }
);

// ✅ Fix: Agar model already compiled hai to existing model use hoga
const CompanySubscription =
    mongoose.models.CompanySubscription ||
    mongoose.model("CompanySubscription", companySubscriptionSchema);

export default CompanySubscription;