import mongoose from "mongoose";

const saleItemSchema = new mongoose.Schema(
    {
        sale: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Sale",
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

        // Product ka final_price (discount ke sath) — us waqt ka price, jo aage badal jaye to bhi purani sale change na ho
        unit_price: {
            type: Number,
            required: true,
            min: 0
        },

        subtotal: {
            type: Number,
            required: true,
            min: 0
        },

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

const SaleItem = mongoose.model("SaleItem", saleItemSchema);

export default SaleItem;