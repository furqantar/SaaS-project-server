import mongoose from "mongoose";

const purchaseItemSchema = new mongoose.Schema(
    {
        purchase: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Purchase",
            required: true
        },

        product: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Product",
            required: true
        },

        quantity: {
            type: Number,
            required: true,
            min: 1
        },

        // Is purchase mein product kitne ka pada (supplier se) — original_price se alag ho sakta hai
        unit_cost: {
            type: Number,
            required: true,
            min: 0
        },

        // quantity * unit_cost — controller mein calculate hoga
        subtotal: {
            type: Number,
            required: true,
            min: 0
        },

        // Multi-tenancy
        company: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Company",
            required: true
        }
    },
    {
        timestamps: true
    }
);

const PurchaseItem = mongoose.model("PurchaseItem", purchaseItemSchema);

export default PurchaseItem;