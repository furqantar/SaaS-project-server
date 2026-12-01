import mongoose from "mongoose";

const supplierSchema = new mongoose.Schema(
    {
        supplier_name: {
            type: String,
            required: true,
            trim: true
        },

        contact_person: {
            type: String,
            trim: true
        },

        phone: {
            type: String,
            required: true,
            trim: true
        },

        email: {
            type: String,
            trim: true,
            lowercase: true
        },

        address: {
            type: String,
            trim: true
        },

        // Multi-tenancy
        company: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Company",
            required: true
        },

        isActive: {
            type: Boolean,
            default: true
        }
    },
    {
        timestamps: true
    }
);

const Supplier = mongoose.model("Supplier", supplierSchema);

export default Supplier;