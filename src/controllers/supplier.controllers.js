import Supplier from "../models/supplier.models.js";

// =======================
// CREATE SUPPLIER
// =======================
export const createSupplier = async (req, res) => {
    try {
        const { supplier_name, contact_person, phone, email, address } = req.body;

        if (!supplier_name || !phone) {
            return res.status(400).json({
                success: false,
                message: "Supplier name and phone are required"
            });
        }

        if (!req.user.company) {
            return res.status(400).json({
                success: false,
                message: "Please create a company first"
            });
        }

        const supplier = await Supplier.create({
            supplier_name: supplier_name.trim(),
            contact_person: contact_person?.trim(),
            phone: phone.trim(),
            email: email?.toLowerCase().trim(),
            address: address?.trim(),
            company: req.user.company
        });

        return res.status(201).json({
            success: true,
            message: "Supplier created successfully",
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
// GET ALL SUPPLIERS
// =======================
export const getSuppliers = async (req, res) => {
    try {
        if (!req.user.company) {
            return res.status(400).json({
                success: false,
                message: "Please create a company first"
            });
        }

        const suppliers = await Supplier.find({
            company: req.user.company,
            
            isActive: true
        }).sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: suppliers.length,
            suppliers
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// GET SINGLE SUPPLIER
// =======================
export const getSupplierById = async (req, res) => {
    try {
        const supplier = await Supplier.findOne({
            _id: req.params.id,
            company: req.user.company
        });

        if (!supplier) {
            return res.status(404).json({
                success: false,
                message: "Supplier not found"
            });
        }

        return res.status(200).json({
            success: true,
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
// UPDATE SUPPLIER
// =======================
export const updateSupplier = async (req, res) => {
    try {
        const { supplier_name, contact_person, phone, email, address } = req.body;

        const supplier = await Supplier.findOne({
            _id: req.params.id,
            company: req.user.company
        });

        if (!supplier) {
            return res.status(404).json({
                success: false,
                message: "Supplier not found"
            });
        }

        if (supplier_name) supplier.supplier_name = supplier_name.trim();
        if (contact_person !== undefined) supplier.contact_person = contact_person.trim();
        if (phone) supplier.phone = phone.trim();
        if (email !== undefined) supplier.email = email.toLowerCase().trim();
        if (address !== undefined) supplier.address = address.trim();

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
// =======================
export const deleteSupplier = async (req, res) => {
    try {
        const supplier = await Supplier.findOneAndUpdate(
            { _id: req.params.id, company: req.user.company },
            { isActive: false },
            { new: true }
        );

        if (!supplier) {
            return res.status(404).json({
                success: false,
                message: "Supplier not found"
            });
        }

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