import mongoose from "mongoose";

const productSchema = new mongoose.Schema(
    {
        product_name: {
            type: String,
            required: true,
            trim: true
        },

        description: {
            type: String,
            trim: true
        },

        sku: {
            type: String,
            trim: true
            // Barcode/SKU — company ke andar unique hona chahiye (index neeche laga hai)
        },

        category: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Category",
            required: true
        },

        // Konsa supplier se ye product aaya — zaroori hai tracking ke liye
        supplier: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Supplier",
            required: true
        },

        // Pricing
        original_price: {
            type: Number,
            required: true,
            min: 0
        },

        // Company-level fixed discount (agar product pe standing discount hai)
        discount_percentage: {
            type: Number,
            default: 0,
            min: 0,
            max: 100
        },

        // Stock
        stock_quantity: {
            type: Number,
            required: true,
            default: 0,
            min: 0
        },

        low_stock_alert: {
            type: Number,
            default: 5 // is se neeche stock jaye to "low stock" samjha jaye
        },

        // Physical location — Floor Helper isse customer ko batayega product kahan hai
        shelf_no: {
            type: String,
            trim: true
        },

        row_no: {
            type: String,
            trim: true
        },

        // Multi-tenancy
        company: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Company",
            required: true
        },

        addedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        isActive: {
            type: Boolean,
            default: true // false karke product "discontinue" kiya ja sakta hai, delete kiye bina
        }
    },
    {
        timestamps: true
    }
);

// Virtual field — final price (discount laga ke) — DB mein store nahi hoti, calculate hoti hai
productSchema.virtual("final_price").get(function () {
    const discount = (this.original_price * this.discount_percentage) / 100;
    return Math.round((this.original_price - discount) * 100) / 100;
});

productSchema.set("toJSON", { virtuals: true });
productSchema.set("toObject", { virtuals: true });


// Ek company ke andar same SKU dobara na ban sake
// Sirf un products pe lagta hai jin ka SKU likha hua hai — bina SKU wale jitne marzi ban sakte hain
productSchema.index(
    { sku: 1, company: 1 },
    { unique: true, partialFilterExpression: { sku: { $type: "string" } } }
);

const Product = mongoose.model("Product", productSchema);

// Purana (ghalat) index database se hata ke naya lagao.
// Pehle khali "" SKU saaf karo, phir indexes sync karo. Har start pe chale to bhi koi nuksan nahi.
Product.updateMany({ sku: "" }, { $unset: { sku: 1 } })
    .then(() => Product.syncIndexes())
    .then(() => console.log("✅ Product indexes synced"))
    .catch((err) => console.error("❌ Product index sync error:", err.message));

export default Product;