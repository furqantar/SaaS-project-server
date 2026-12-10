import mongoose from "mongoose";

// Customer ke udhaar (khata) ki har entry
// type "credit"  = customer ne udhaar liya (balance badhta hai)
// type "payment" = customer ne paise wapis diye (balance kam hota hai)
const customerCreditSchema = new mongoose.Schema(
    {
        customer: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Customer",
            required: true
        },

        type: {
            type: String,
            enum: ["credit", "payment"],
            required: true
        },

        amount: {
            type: Number,
            required: true,
            min: 1
        },

        // Is entry ke baad kitna baqi raha
        balance_after: {
            type: Number,
            required: true
        },

        note: {
            type: String,
            trim: true,
            maxlength: 200
        },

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

customerCreditSchema.index({ company: 1, customer: 1, createdAt: -1 });

// Model pehle se bana ho to wahi istemal karo (do dafa load hone pe crash na ho)
const CustomerCredit = mongoose.models.CustomerCredit || mongoose.model("CustomerCredit", customerCreditSchema);

export default CustomerCredit;