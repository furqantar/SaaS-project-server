import Product from "../models/product.models.js";
import Category from "../models/category.models.js";
import Supplier from "../models/supplier.models.js";

// =======================
// CREATE PRODUCT
// =======================
export const createProduct = async (req, res) => {
    try {
        const {
            product_name,
            description,
            sku,
            category,
            supplier,
            original_price,
            discount_percentage,
            stock_quantity,
            low_stock_alert,
            shelf_no,
            row_no
        } = req.body;

        if (!product_name || !category || !supplier || original_price === undefined) {
            return res.status(400).json({
                success: false,
                message: "Product name, category, supplier and original_price are required"
            });
        }

        if (!req.user.company) {
            return res.status(400).json({
                success: false,
                message: "Please create a company first"
            });
        }

        // Category isi company ki honi chahiye
        const validCategory = await Category.findOne({
            _id: category,
            company: req.user.company
        });

        if (!validCategory) {
            return res.status(404).json({
                success: false,
                message: "Category not found in your company"
            });
        }

        // Supplier bhi isi company ka hona chahiye
        const validSupplier = await Supplier.findOne({
            _id: supplier,
            company: req.user.company
        });

        if (!validSupplier) {
            return res.status(404).json({
                success: false,
                message: "Supplier not found in your company"
            });
        }

        const product = await Product.create({
            product_name: product_name.trim(),
            description: description?.trim(),
            sku: sku?.trim(),
            category,
            supplier,
            original_price,
            discount_percentage: discount_percentage || 0,
            stock_quantity: stock_quantity || 0,
            low_stock_alert: low_stock_alert || 5,
            shelf_no: shelf_no?.trim(),
            row_no: row_no?.trim(),
            company: req.user.company,
            addedBy: req.user.id
        });

        return res.status(201).json({
            success: true,
            message: "Product created successfully",
            product
        });

    } catch (error) {
        // Duplicate SKU error ko readable banao
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "A product with this SKU already exists in your company"
            });
        }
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
        if (!req.user.company) {
            return res.status(400).json({
                success: false,
                message: "Please create a company first"
            });
        }

        const products = await Product.find({
            company: req.user.company,
            isActive: true
        })
            .populate("category", "category_name")
            .populate("supplier", "supplier_name")
            .sort({ createdAt: -1 });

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
        const product = await Product.findOne({
            _id: req.params.id,
            company: req.user.company
        })
            .populate("category", "category_name")
            .populate("supplier", "supplier_name");

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found"
            });
        }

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
// UPDATE PRODUCT
// =======================
export const updateProduct = async (req, res) => {
    try {
        const {
            product_name,
            description,
            sku,
            category,
            supplier,
            original_price,
            discount_percentage,
            low_stock_alert,
            shelf_no,
            row_no
        } = req.body;

        const product = await Product.findOne({
            _id: req.params.id,
            company: req.user.company
        });

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found"
            });
        }

        if (product_name) product.product_name = product_name.trim();
        if (description !== undefined) product.description = description.trim();
        if (sku !== undefined) product.sku = sku.trim();
        if (category) product.category = category;
        if (supplier) product.supplier = supplier;
        if (original_price !== undefined) product.original_price = original_price;
        if (discount_percentage !== undefined) product.discount_percentage = discount_percentage;
        if (low_stock_alert !== undefined) product.low_stock_alert = low_stock_alert;
        if (shelf_no !== undefined) product.shelf_no = shelf_no.trim();
        if (row_no !== undefined) product.row_no = row_no.trim();

        await product.save();

        return res.status(200).json({
            success: true,
            message: "Product updated successfully",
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
// UPDATE STOCK ONLY (restock / manual adjustment)
// =======================
// body: { quantity, type }  type = "add" | "remove"
export const updateStock = async (req, res) => {
    try {
        const { quantity, type } = req.body;

        if (!quantity || !["add", "remove"].includes(type)) {
            return res.status(400).json({
                success: false,
                message: "Quantity and valid type (add/remove) are required"
            });
        }

        const product = await Product.findOne({
            _id: req.params.id,
            company: req.user.company
        });

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found"
            });
        }

        if (type === "add") {
            product.stock_quantity += Number(quantity);
        } else {
            if (product.stock_quantity < quantity) {
                return res.status(400).json({
                    success: false,
                    message: "Not enough stock to remove"
                });
            }
            product.stock_quantity -= Number(quantity);
        }

        await product.save();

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
        const { name } = req.query;

        if (!name) {
            return res.status(400).json({
                success: false,
                message: "Product name is required to search"
            });
        }

        const products = await Product.find({
            company: req.user.company,
            isActive: true,
            product_name: { $regex: name, $options: "i" }
        }).select("product_name shelf_no row_no"); // sirf ye fields — price/stock nahi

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
export const deleteProduct = async (req, res) => {
    try {
        const product = await Product.findOneAndUpdate(
            { _id: req.params.id, company: req.user.company },
            { isActive: false },
            { new: true }
        );

        if (!product) {
            return res.status(404).json({
                success: false,
                message: "Product not found"
            });
        }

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