import mongoose from "mongoose";
import Customer from "../models/customer.models.js";
import CustomerCredit from "../models/customer.models.js";
import Sale from "../models/sale.models.js";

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
        message: "Customer not found"
    });

const clean = (v, max) => (v === undefined || v === null ? undefined : String(v).trim().slice(0, max));
const cleanPhone = (v) => (v === undefined || v === null ? undefined : String(v).replace(/[\s-]/g, "").trim());

const PHONE_RE = /^(\+92|0)3\d{9}$|^0\d{9,10}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const round2 = (n) => Math.round(n * 100) / 100;

const validate = ({ customer_name, phone, email }, isCreate) => {
    if (isCreate || customer_name !== undefined) {
        if (!customer_name) return "Customer ka naam zaroori hai";
    }
    // Phone optional hai — likha ho to sahi hona chahiye
    if (phone && !PHONE_RE.test(phone)) return "Phone number sahi nahi hai (masalan 03001234567)";
    if (email && !EMAIL_RE.test(email)) return "Email sahi nahi hai";
    return null;
};

// Same phone ka active customer dobara na bane
const findDuplicatePhone = (phone, company, excludeId) => {
    if (!phone) return null;
    const filter = { company, phone, isActive: true };
    if (excludeId) filter._id = { $ne: excludeId };
    return Customer.findOne(filter);
};

// =======================
// CREATE CUSTOMER
// =======================
export const createCustomer = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const data = {
            customer_name: clean(req.body.customer_name, 80),
            phone: cleanPhone(req.body.phone) || undefined,
            email: clean(req.body.email, 120)?.toLowerCase() || undefined,
            address: clean(req.body.address, 250) || undefined
        };

        const error = validate(data, true);
        if (error) return res.status(400).json({ success: false, message: error });

        if (await findDuplicatePhone(data.phone, req.user.company)) {
            return res.status(409).json({
                success: false,
                message: "Is phone number ka customer pehle se maujood hai"
            });
        }

        const customer = await Customer.create({ ...data, company: req.user.company });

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
// GET ALL CUSTOMERS (khareedari ke hisaab ke saath)
// =======================
export const getCustomers = async (req, res) => {
    try {
        if (!req.user.company) return noCompany(res);

        const companyId = new mongoose.Types.ObjectId(req.user.company);

        const [customers, stats] = await Promise.all([
            Customer.find({ company: companyId, isActive: true }).sort({ createdAt: -1 }).lean(),
            Sale.aggregate([
                { $match: { company: companyId, status: "completed", customer: { $ne: null } } },
                {
                    $group: {
                        _id: "$customer",
                        total_spent: { $sum: "$final_amount" },
                        bill_count: { $sum: 1 },
                        last_visit: { $max: "$createdAt" }
                    }
                }
            ])
        ]);

        const map = new Map(stats.map((s) => [String(s._id), s]));

        const result = customers.map((c) => {
            const s = map.get(String(c._id));
            return {
                ...c,
                total_spent: round2(s?.total_spent || 0),
                bill_count: s?.bill_count || 0,
                last_visit: s?.last_visit || null
            };
        });

        return res.status(200).json({
            success: true,
            count: result.length,
            customers: result
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// GET SINGLE CUSTOMER (bills + khata ke saath)
// =======================
export const getCustomerById = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const customer = await Customer.findOne({
            _id: req.params.id,
            company: req.user.company,
            isActive: true
        }).lean();

        if (!customer) return notFound(res);

        const [sales, credits] = await Promise.all([
            Sale.find({ customer: customer._id, company: req.user.company })
                .select("final_amount extra_discount payment_method status createdAt")
                .sort({ createdAt: -1 })
                .limit(50)
                .lean(),
            CustomerCredit.find({ customer: customer._id, company: req.user.company })
                .populate("createdBy", "name")
                .sort({ createdAt: -1 })
                .limit(100)
                .lean()
        ]);

        const completed = sales.filter((s) => s.status === "completed");

        return res.status(200).json({
            success: true,
            customer: {
                ...customer,
                total_spent: round2(completed.reduce((t, s) => t + s.final_amount, 0)),
                bill_count: completed.length,
                last_visit: completed[0]?.createdAt || null
            },
            sales,
            credits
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
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const customer = await Customer.findOne({
            _id: req.params.id,
            company: req.user.company,
            isActive: true
        });

        if (!customer) return notFound(res);

        const data = {
            customer_name: clean(req.body.customer_name, 80),
            phone: cleanPhone(req.body.phone),
            email: clean(req.body.email, 120)?.toLowerCase(),
            address: clean(req.body.address, 250)
        };

        const error = validate(data, false);
        if (error) return res.status(400).json({ success: false, message: error });

        if (data.phone && (await findDuplicatePhone(data.phone, req.user.company, customer._id))) {
            return res.status(409).json({
                success: false,
                message: "Is phone number ka customer pehle se maujood hai"
            });
        }

        if (data.customer_name !== undefined) customer.customer_name = data.customer_name;
        if (data.phone !== undefined) customer.phone = data.phone || undefined;
        if (data.email !== undefined) customer.email = data.email || undefined;
        if (data.address !== undefined) customer.address = data.address || undefined;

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
// KHATA ENTRY (udhaar diya / paise wapis liye)
// =======================
// POST /api/customers/:id/credit
// body: { type: "credit" | "payment", amount: 500, note: "optional" }
export const addCreditEntry = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const { type } = req.body;
        const amount = round2(Number(req.body.amount));
        const note = clean(req.body.note, 200) || undefined;

        if (!["credit", "payment"].includes(type)) {
            return res.status(400).json({ success: false, message: "Type credit ya payment hona chahiye" });
        }
        if (!Number.isFinite(amount) || amount < 1) {
            return res.status(400).json({ success: false, message: "Raqam 1 ya zyada honi chahiye" });
        }

        const filter = { _id: req.params.id, company: req.user.company, isActive: true };

        // Atomic: payment baqi raqam se zyada na ho
        const customer =
            type === "credit"
                ? await Customer.findOneAndUpdate(filter, { $inc: { credit_balance: amount } }, { new: true })
                : await Customer.findOneAndUpdate(
                      { ...filter, credit_balance: { $gte: amount } },
                      { $inc: { credit_balance: -amount } },
                      { new: true }
                  );

        if (!customer) {
            const existing = await Customer.findOne(filter).select("credit_balance");
            if (!existing) return notFound(res);
            return res.status(400).json({
                success: false,
                message: `Customer ka sirf Rs ${existing.credit_balance} baqi hai, is se zyada wapis nahi le sakte`
            });
        }

        let entry;
        try {
            entry = await CustomerCredit.create({
                customer: customer._id,
                type,
                amount,
                balance_after: customer.credit_balance,
                note,
                company: req.user.company,
                createdBy: req.user._id
            });
        } catch (err) {
            // Entry save na ho to balance wapis kar do
            await Customer.updateOne({ _id: customer._id }, { $inc: { credit_balance: type === "credit" ? -amount : amount } });
            throw err;
        }

        return res.status(201).json({
            success: true,
            message: type === "credit" ? "Udhaar likh diya" : "Payment wasool ho gayi",
            credit_balance: customer.credit_balance,
            entry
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
// Udhaar baqi ho to delete nahi hoga
// =======================
export const deleteCustomer = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return notFound(res);

        const customer = await Customer.findOneAndUpdate(
            { _id: req.params.id, company: req.user.company, isActive: true, credit_balance: { $lte: 0 } },
            { isActive: false },
            { new: true }
        );

        if (!customer) {
            const existing = await Customer.findOne({ _id: req.params.id, company: req.user.company, isActive: true }).select(
                "credit_balance"
            );
            if (!existing) return notFound(res);
            return res.status(409).json({
                success: false,
                message: `Is customer ka Rs ${existing.credit_balance} udhaar baqi hai. Pehle hisaab saaf karein.`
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