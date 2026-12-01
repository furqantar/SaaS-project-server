import Customer from "../models/customer.models.js";

// =======================
// CREATE CUSTOMER
// =======================
export const createCustomer = async (req, res) => {
    try {
        const { customer_name, phone, email, address } = req.body;

        if (!customer_name) {
            return res.status(400).json({
                success: false,
                message: "Customer name is required"
            });
        }

        if (!req.user.company) {
            return res.status(400).json({
                success: false,
                message: "Please create a company first"
            });
        }

        const customer = await Customer.create({
            customer_name: customer_name.trim(),
            phone: phone?.trim(),
            email: email?.toLowerCase().trim(),
            address: address?.trim(),
            company: req.user.company
        });

        return res.status(201).json({
            success: true,
            message: "Customer created successfully",
            customer
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// GET ALL CUSTOMERS
// =======================
export const getCustomers = async (req, res) => {
    try {
        const customers = await Customer.find({
            company: req.user.company,
            isActive: true
        }).sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: customers.length,
            customers
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// GET SINGLE CUSTOMER
// =======================
export const getCustomerById = async (req, res) => {
    try {
        const customer = await Customer.findOne({
            _id: req.params.id,
            company: req.user.company
        });

        if (!customer) {
            return res.status(404).json({
                success: false,
                message: "Customer not found"
            });
        }

        return res.status(200).json({
            success: true,
            customer
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// UPDATE CUSTOMER
// =======================
export const updateCustomer = async (req, res) => {
    try {
        const { customer_name, phone, email, address } = req.body;

        const customer = await Customer.findOne({
            _id: req.params.id,
            company: req.user.company
        });

        if (!customer) {
            return res.status(404).json({
                success: false,
                message: "Customer not found"
            });
        }

        if (customer_name) customer.customer_name = customer_name.trim();
        if (phone !== undefined) customer.phone = phone.trim();
        if (email !== undefined) customer.email = email.toLowerCase().trim();
        if (address !== undefined) customer.address = address.trim();

        await customer.save();

        return res.status(200).json({
            success: true,
            message: "Customer updated successfully",
            customer
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// DELETE CUSTOMER (soft delete)
// =======================
export const deleteCustomer = async (req, res) => {
    try {
        const customer = await Customer.findOneAndUpdate(
            { _id: req.params.id, company: req.user.company },
            { isActive: false },
            { new: true }
        );

        if (!customer) {
            return res.status(404).json({
                success: false,
                message: "Customer not found"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Customer deleted successfully"
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};