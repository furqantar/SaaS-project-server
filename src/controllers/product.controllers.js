import mongoose from "mongoose";
import Product from "../models/product.models.js";
import Category from "../models/category.models.js";
import Supplier from "../models/supplier.models.js";

// =======================
// Helpers
// =======================

const noCompany = (res) =>
    res.status(400).json({
        success: false,
        message: "Please create a company first"
    });

const notFound = (res) =>
    res.status(404).json({
        success: false,
        message: "Product not found"
    });

// "" ya ghalat value ko undefined bana do, warna number
const toNumber = (v) => {
    if (v === undefined || v === null || v === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
};

// Khali SKU ko undefined rakho — "" save hua to doosra bina SKU wala product duplicate error dega
const cleanSku = (v) => {
    if (v === undefined || v === null) return undefined;
    const s = String(v).trim();
    return s ? s : undefined;
};

const cleanText = (v, max) => (v === undefined || v === null ? undefined : String(v).trim().slice(0, max));

// Numbers ki validation — ghalat ho to error message wapas karo
const validateNumbers = ({ original_price, discount_percentage, stock_quantity, low_stock_alert }) => {
    if (original_price !== undefined && (Number.isNaN(original_price) || original_price < 0)) {
        return "Price sahi number honi chahiye (0 ya zyada)";
    }
    if (discount_percentage !== undefined && (Number.isNaN(discount_percentage) || discount_percentage < 0 || discount_percentage > 100)) {
        return "Discount 0 se 100 ke darmiyan hona chahiye";
    }
    if (stock_quantity !== undefined && (Number.isNaN(stock_quantity) || stock_quantity < 0 || !Number.isInteger(stock_quantity))) {
        return "Stock poora number hona chahiye (0 ya zyada)";
    }
    if (low_stock_alert !== undefined && (Number.isNaN(low_stock_alert) || low_stock_alert < 0 || !Number.isInteger(low_stock_alert))) {
        return "Low stock alert poora number hona chahiye (0 ya zyada)";
    }
    return null;
};

// Category aur supplier dono isi company ke hon (doosri company ka data link na ho sake)
const checkRefs = async ({ category, supplier }, company) => {
    if (category !== undefined) {
        if (!mongoose.isValidObjectId(category)) return "Category sahi nahi hai";
        const ok = await Category.exists({ _id: category, company });
        if (!ok) return "Category not found in your company";
    }
    if (supplier !== undefined) {
        if (!mongoose.isValidObjectId(supplier)) return "Supplier sahi nahi hai";
        const ok = await Supplier.exists({ _id: supplier, company, isActive: true });
        if (!ok) return "Supplier not found in your company";
    }
    return null;
};

const duplicateSku = (res) =>
    res.status(409).json({
        success: false,
        message: "Is SKU ka product pehle se maujood hai"
    });

const populateRefs = (query) =>
    query.populate("category", "category_name").populate("supplier", "supplier_name phone");

// =======================
// CREATE PRODUCT
// =======================
export const createProduct = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const product_name = cleanText(req.body.product_name, 120);
        const { category, supplier } = req.body;

        const nums = {
            original_price: toNumber(req.body.original_price),
            discount_percentage: toNumber(req.body.discount_percentage),
            stock_quantity: toNumber(req.body.stock_quantity),
            low_stock_alert: toNumber(req.body.low_stock_alert)
        };

        if (!product_name || !category || !supplier || nums.original_price === undefined) {
            return res.status(400).json({
                success: false,
                message: "Product name, category, supplier aur price zaroori hain"
            });
        }

        const numError = validateNumbers(nums);
        if (numError) return res.status(400).json({ success: false, message: numError });

        const refError = await checkRefs({ category, supplier }, req.user.company);
        if (refError) return res.status(404).json({ success: false, message: refError });

        const created = await Product.create({
            product_name,
            description: cleanText(req.body.description, 500),
            sku: cleanSku(req.body.sku),
            category,
            supplier,
            original_price: nums.original_price,
            discount_percentage: nums.discount_percentage ?? 0,
            stock_quantity: nums.stock_quantity ?? 0,
            low_stock_alert: nums.low_stock_alert ?? 5,
            shelf_no: cleanText(req.body.shelf_no, 20),
            row_no: cleanText(req.body.row_no, 20),
            company: req.user.company,
            addedBy: req.user._id
        });

        const product = await populateRefs(Product.findById(created._id));

        return res.status(201).json({
            success: true,
            message: "Product created successfully",
            product
        });
    } catch (error) {
        if (error.code === 11000) return duplicateSku(res);
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// GET ALL PRODUCTS
// =======================
export const getProducts = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const products = await populateRefs(
            Product.find({
                company: req.user.company,
                isActive: true
            })
        ).sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: products.length,
            products
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// GET SINGLE PRODUCT
// =======================
export const getProductById = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const product = await populateRefs(
            Product.findOne({
                _id: req.params.id,
                company: req.user.company,
                isActive: true
            })
        );

        if (!product) return notFound(res);

        return res.status(200).json({
            success: true,
            product
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// UPDATE PRODUCT (stock yahan se nahi badalta — uske liye /stock route hai)
// =======================
export const updateProduct = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const product = await Product.findOne({
            _id: req.params.id,
            company: req.user.company,
            isActive: true
        });

        if (!product) return notFound(res);

        const { category, supplier } = req.body;

        const nums = {
            original_price: toNumber(req.body.original_price),
            discount_percentage: toNumber(req.body.discount_percentage),
            low_stock_alert: toNumber(req.body.low_stock_alert)
        };

        const numError = validateNumbers(nums);
        if (numError) return res.status(400).json({ success: false, message: numError });

        const refError = await checkRefs(
            { category: category || undefined, supplier: supplier || undefined },
            req.user.company
        );
        if (refError) return res.status(404).json({ success: false, message: refError });

        if (req.body.product_name !== undefined) {
            const name = cleanText(req.body.product_name, 120);
            if (!name) return res.status(400).json({ success: false, message: "Product name khali nahi ho sakta" });
            product.product_name = name;
        }
        if (req.body.description !== undefined) product.description = cleanText(req.body.description, 500);
        if (req.body.sku !== undefined) product.sku = cleanSku(req.body.sku);
        if (category) product.category = category;
        if (supplier) product.supplier = supplier;
        if (nums.original_price !== undefined) product.original_price = nums.original_price;
        if (nums.discount_percentage !== undefined) product.discount_percentage = nums.discount_percentage;
        if (nums.low_stock_alert !== undefined) product.low_stock_alert = nums.low_stock_alert;
        if (req.body.shelf_no !== undefined) product.shelf_no = cleanText(req.body.shelf_no, 20);
        if (req.body.row_no !== undefined) product.row_no = cleanText(req.body.row_no, 20);

        await product.save();

        const updated = await populateRefs(Product.findById(product._id));

        return res.status(200).json({
            success: true,
            message: "Product updated successfully",
            product: updated
        });
    } catch (error) {
        if (error.code === 11000) return duplicateSku(res);
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// UPDATE STOCK ONLY (restock / manual adjustment)
// =======================
// body: { quantity, type }  type = "add" | "remove"
export const updateStock = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const quantity = Number(req.body.quantity);
        const { type } = req.body;

        if (!Number.isInteger(quantity) || quantity <= 0 || !["add", "remove"].includes(type)) {
            return res.status(400).json({
                success: false,
                message: "Quantity (1 ya zyada) aur type (add/remove) zaroori hain"
            });
        }

        const filter = { _id: req.params.id, company: req.user.company, isActive: true };

        // Atomic update — do log ek saath stock badlein to bhi hisaab ghalat na ho
        let product;
        if (type === "add") {
            product = await Product.findOneAndUpdate(filter, { $inc: { stock_quantity: quantity } }, { new: true });
        } else {
            product = await Product.findOneAndUpdate(
                { ...filter, stock_quantity: { $gte: quantity } },
                { $inc: { stock_quantity: -quantity } },
                { new: true }
            );

            if (!product) {
                const exists = await Product.exists(filter);
                if (!exists) return notFound(res);
                return res.status(400).json({
                    success: false,
                    message: "Itna stock maujood nahi hai"
                });
            }
        }

        if (!product) return notFound(res);

        return res.status(200).json({
            success: true,
            message: "Stock updated successfully",
            stock_quantity: product.stock_quantity
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// LOCATE PRODUCT (Floor Helper ke liye — sirf naam + location)
// =======================
// GET /api/products/locate?name=xyz
export const locateProduct = async (req, res) => {
    try {
        const name = String(req.query.name || "").trim();

        if (!name) {
            return res.status(400).json({
                success: false,
                message: "Product name is required to search"
            });
        }

        const safe = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        const products = await Product.find({
            company: req.user.company,
            isActive: true,
            product_name: { $regex: safe, $options: "i" }
        })
            .select("product_name shelf_no row_no") // sirf ye fields — price/stock nahi
            .limit(20);

        return res.status(200).json({
            success: true,
            count: products.length,
            products
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// DELETE PRODUCT (soft delete)
// =======================
// NOTE: Hard delete nahi kar rahe — isActive false kar rahe hain, taake
// purani sales/reports mein product ka reference tootey nahi.
// SKU hata dete hain taake wahi SKU naye product pe dobara lag sake.
export const deleteProduct = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const product = await Product.findOneAndUpdate(
            { _id: req.params.id, company: req.user.company, isActive: true },
            { isActive: false, $unset: { sku: 1 } },
            { new: true }
        );

        if (!product) return notFound(res);

        return res.status(200).json({
            success: true,
            message: "Product deleted successfully"
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};