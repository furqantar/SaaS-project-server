import mongoose from "mongoose";

// Customer ke udhaar (khata) ki har entry
const customerCreditSchema = new mongoose.Schema(
    {
        customer: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", required: true },
        type: { type: String, enum: ["credit", "payment"], required: true },
        amount: { type: Number, required: true, min: 1 },
        balance_after: { type: Number, required: true },
        note: { type: String, trim: true, maxlength: 200 },
        company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
        createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
    },
    { timestamps: true }
);

customerCreditSchema.index({ company: 1, customer: 1, createdAt: -1 });

const CustomerCredit = mongoose.model("CustomerCredit", customerCreditSchema);

export default CustomerCredit;