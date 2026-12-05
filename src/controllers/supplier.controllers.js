import mongoose from "mongoose";
import Supplier from "../models/supplier.models.js";
import Product from "../models/product.models.js";
import Purchase from "../models/purchase.models.js";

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
        message: "Supplier not found"
    });

const clean = (v, max) => (v === undefined || v === null ? undefined : String(v).trim().slice(0, max));

// Phone se spaces/dashes hata do: "0300-123 4567" -> "03001234567"
const cleanPhone = (v) => (v === undefined || v === null ? undefined : String(v).replace(/[\s-]/g, "").trim());

const PHONE_RE = /^(\+92|0)3\d{9}$|^0\d{9,10}$/; // mobile (03xx) ya landline (042..., 061...)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const validate = ({ supplier_name, phone, email }, isCreate) => {
    if (isCreate || supplier_name !== undefined) {
        if (!supplier_name) return "Supplier ka naam zaroori hai";
    }
    if (isCreate || phone !== undefined) {
        if (!phone) return "Phone number zaroori hai";
        if (!PHONE_RE.test(phone)) return "Phone number sahi nahi hai (masalan 03001234567)";
    }
    if (email && !EMAIL_RE.test(email)) return "Email sahi nahi hai";
    return null;
};

// Same company mein same phone wala active supplier dobara na bane
const findDuplicatePhone = (phone, company, excludeId) => {
    const filter = { company, phone, isActive: true };
    if (excludeId) filter._id = { $ne: excludeId };
    return Supplier.findOne(filter);
};

// Har supplier ke products aur purchases ka hisaab
const buildStats = async (companyId) => {
    const [productStats, purchaseStats] = await Promise.all([
        Product.aggregate([
            { $match: { company: companyId, isActive: true } },
            {
                $group: {
                    _id: "$supplier",
                    product_count: { $sum: 1 },
                    total_stock: { $sum: { $ifNull: ["$stock_quantity", 0] } },
                    stock_value: {
                        $sum: {
                            $multiply: [{ $ifNull: ["$stock_quantity", 0] }, { $ifNull: ["$original_price", 0] }]
                        }
                    },
                    low_stock: {
                        $sum: { $cond: [{ $lte: ["$stock_quantity", { $ifNull: ["$low_stock_alert", 5] }] }, 1, 0] }
                    }
                }
            }
        ]),
        Purchase.aggregate([
            { $match: { company: companyId, status: { $ne: "cancelled" } } },
            {
                $group: {
                    _id: "$supplier",
                    purchase_count: { $sum: 1 },
                    purchase_total: { $sum: { $ifNull: ["$total_amount", 0] } },
                    last_purchase: { $max: "$purchase_date" }
                }
            }
        ])
    ]);

    const map = new Map();
    for (const s of productStats) map.set(String(s._id), { ...s });
    for (const s of purchaseStats) map.set(String(s._id), { ...(map.get(String(s._id)) || {}), ...s });
    return map;
};

const withStats = (supplier, stats) => {
    const s = stats?.get(String(supplier._id)) || {};
    return {
        ...supplier,
        product_count: s.product_count || 0,
        total_stock: s.total_stock || 0,
        stock_value: s.stock_value || 0,
        low_stock: s.low_stock || 0,
        purchase_count: s.purchase_count || 0,
        purchase_total: s.purchase_total || 0,
        last_purchase: s.last_purchase || null
    };
};

// =======================
// CREATE SUPPLIER
// =======================
export const createSupplier = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const data = {
            supplier_name: clean(req.body.supplier_name, 80),
            contact_person: clean(req.body.contact_person, 80),
            phone: cleanPhone(req.body.phone),
            email: clean(req.body.email, 120)?.toLowerCase(),
            address: clean(req.body.address, 250)
        };

        const error = validate(data, true);
        if (error) return res.status(400).json({ success: false, message: error });

        if (await findDuplicatePhone(data.phone, req.user.company)) {
            return res.status(409).json({
                success: false,
                message: "Is phone number ka supplier pehle se maujood hai"
            });
        }

        const supplier = await Supplier.create({ ...data, company: req.user.company });

        return res.status(201).json({
            success: true,
            message: "Supplier created successfully",
            supplier: withStats(supplier.toObject(), null)
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// GET ALL SUPPLIERS (products aur purchases ke hisaab ke saath)
// =======================
export const getSuppliers = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const companyId = new mongoose.Types.ObjectId(req.user.company);

        const [suppliers, stats] = await Promise.all([
            Supplier.find({ company: companyId, isActive: true }).sort({ createdAt: -1 }).lean(),
            buildStats(companyId)
        ]);

        const result = suppliers.map((s) => withStats(s, stats));

        return res.status(200).json({
            success: true,
            count: result.length,
            suppliers: result
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// GET SINGLE SUPPLIER (us ke products ki list ke saath)
// =======================
export const getSupplierById = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const supplier = await Supplier.findOne({
            _id: req.params.id,
            company: req.user.company,
            isActive: true
        }).lean();

        if (!supplier) return notFound(res);

        const products = await Product.find({
            supplier: supplier._id,
            company: req.user.company,
            isActive: true
        })
            .select("product_name sku stock_quantity low_stock_alert original_price discount_percentage")
            .sort({ product_name: 1 })
            .limit(200);

        return res.status(200).json({
            success: true,
            supplier,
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
// UPDATE SUPPLIER
// =======================
export const updateSupplier = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const supplier = await Supplier.findOne({
            _id: req.params.id,
            company: req.user.company,
            isActive: true
        });

        if (!supplier) return notFound(res);

        const data = {
            supplier_name: clean(req.body.supplier_name, 80),
            contact_person: clean(req.body.contact_person, 80),
            phone: cleanPhone(req.body.phone),
            email: clean(req.body.email, 120)?.toLowerCase(),
            address: clean(req.body.address, 250)
        };

        const error = validate(data, false);
        if (error) return res.status(400).json({ success: false, message: error });

        if (data.phone && (await findDuplicatePhone(data.phone, req.user.company, supplier._id))) {
            return res.status(409).json({
                success: false,
                message: "Is phone number ka supplier pehle se maujood hai"
            });
        }

        if (data.supplier_name !== undefined) supplier.supplier_name = data.supplier_name;
        if (data.contact_person !== undefined) supplier.contact_person = data.contact_person;
        if (data.phone !== undefined) supplier.phone = data.phone;
        if (data.email !== undefined) supplier.email = data.email;
        if (data.address !== undefined) supplier.address = data.address;

        await supplier.save();

        return res.status(200).json({
            success: true,
            message: "Supplier updated successfully",
            supplier
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// DELETE SUPPLIER (soft delete)
// Agar is supplier ke products abhi list mein hain to delete nahi hoga
// =======================
export const deleteSupplier = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const productCount = await Product.countDocuments({
            supplier: req.params.id,
            company: req.user.company,
            isActive: true
        });

        if (productCount > 0) {
            return res.status(409).json({
                success: false,
                message: `Is supplier ke ${productCount} product(s) hain. Pehle un products ka supplier badlein, phir delete karein.`
            });
        }

        const supplier = await Supplier.findOneAndUpdate(
            { _id: req.params.id, company: req.user.company, isActive: true },
            { isActive: false },
            { new: true }
        );

        if (!supplier) return notFound(res);

        return res.status(200).json({
            success: true,
            message: "Supplier deleted successfully"
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};