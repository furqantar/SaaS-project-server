import mongoose from "mongoose";
import bcrypt from "bcrypt";
import User from "../models/user.models.js";
import Company from "../models/company.models.js";
import CompanyRequest from "../models/companyRequest.models.js";
import { notifyUsers } from "../services/Notification.service.js";

// =======================================================================
// SUPER ADMIN MANAGEMENT — sirf Platform Owner
// Platform Owner Super Admin banata hai, uska access band/chalu karta hai,
// password reset karta hai, ya usay hata deta hai.
// =======================================================================

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const serverError = (res, error) => res.status(500).json({ success: false, message: error.message });

const badId = (res) => res.status(400).json({ success: false, message: "Invalid admin id" });

// Sirf super-admin role wale user ko dhoondo (kisi owner ya platform-owner ko galti se na chhed dein)
const findSuperAdmin = (id) => User.findOne({ _id: id, role: "super-admin" });

// Mongo duplicate key error ko saaf message mein badlo
const duplicateMessage = (error) => {
    const field = Object.keys(error.keyPattern || {})[0];
    if (field === "email") return "Is email se pehle hi account bana hua hai";
    if (field === "phone") return "Is phone number se pehle hi account bana hua hai";
    return "Yeh account pehle se maujood hai";
};

// =======================
// 1. SAARE SUPER ADMINS
// =======================
// GET /api/admins
export const getSuperAdmins = async (req, res) => {
    try {
        const admins = await User.find({ role: "super-admin" })
            .select("name email phone isActive createdAt")
            .sort({ createdAt: -1 })
            .lean();

        const ids = admins.map((a) => a._id);

        // Har admin ne kitni companies banayin aur kitni requests review kin
        const [companies, reviews] = ids.length
            ? await Promise.all([
                  Company.aggregate([
                      { $match: { createdBySuperAdmin: { $in: ids } } },
                      { $group: { _id: "$createdBySuperAdmin", count: { $sum: 1 } } }
                  ]),
                  CompanyRequest.aggregate([
                      { $match: { reviewedBy: { $in: ids } } },
                      { $group: { _id: "$reviewedBy", count: { $sum: 1 } } }
                  ])
              ])
            : [[], []];

        const companyMap = new Map(companies.map((c) => [String(c._id), c.count]));
        const reviewMap = new Map(reviews.map((r) => [String(r._id), r.count]));

        return res.status(200).json({
            success: true,
            count: admins.length,
            admins: admins.map((a) => ({
                ...a,
                isActive: a.isActive !== false,
                companies_created: companyMap.get(String(a._id)) || 0,
                requests_reviewed: reviewMap.get(String(a._id)) || 0
            }))
        });
    } catch (error) {
        return serverError(res, error);
    }
};

// =======================
// 2. NAYA SUPER ADMIN BANAO (login access do)
// =======================
// POST /api/admins
// body: { name, email, phone, password }
export const createSuperAdmin = async (req, res) => {
    try {
        const { name, email, phone, password } = req.body || {};

        if (!name?.trim() || !email?.trim() || !phone?.trim() || !password) {
            return res.status(400).json({
                success: false,
                message: "Name, email, phone aur password sab zaroori hain"
            });
        }
        if (!EMAIL_RX.test(email.trim())) {
            return res.status(400).json({ success: false, message: "Email theek nahi hai" });
        }
        if (phone.trim().length < 11) {
            return res.status(400).json({ success: false, message: "Phone number kam az kam 11 digits ka ho" });
        }
        if (String(password).length < 6) {
            return res.status(400).json({ success: false, message: "Password kam az kam 6 characters ka ho" });
        }

        const hashedPassword = await bcrypt.hash(String(password), 10);

        const admin = await User.create({
            name: name.trim(),
            email: email.toLowerCase().trim(),
            phone: phone.trim(),
            password: hashedPassword,
            role: "super-admin",
            isActive: true
        });

        await notifyUsers([admin._id], {
            title: "Khush amdeed!",
            message: `${req.user.name} ne aapko Super Admin banaya hai. Company requests aapke paas review ke liye aayengi.`,
            link: "/super-admin"
        });

        return res.status(201).json({
            success: true,
            message: "Super Admin created — ab woh is email aur password se login kar sakta hai",
            admin: {
                _id: admin._id,
                name: admin.name,
                email: admin.email,
                phone: admin.phone,
                isActive: true,
                createdAt: admin.createdAt
            }
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ success: false, message: duplicateMessage(error) });
        }
        return serverError(res, error);
    }
};

// =======================
// 3. ACCESS BAND / CHALU
// =======================
// PATCH /api/admins/:id/access
// body: { isActive: true | false }
export const setSuperAdminAccess = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) return badId(res);

        const { isActive } = req.body || {};
        if (typeof isActive !== "boolean") {
            return res.status(400).json({ success: false, message: "isActive true ya false hona chahiye" });
        }

        const admin = await findSuperAdmin(req.params.id);
        if (!admin) {
            return res.status(404).json({ success: false, message: "Super Admin not found" });
        }

        admin.isActive = isActive;
        await admin.save();

        return res.status(200).json({
            success: true,
            message: isActive ? `${admin.name} ka access chalu kar diya` : `${admin.name} ka access band kar diya`,
            admin: { _id: admin._id, isActive: admin.isActive }
        });
    } catch (error) {
        return serverError(res, error);
    }
};

// =======================
// 4. PASSWORD RESET
// =======================
// PATCH /api/admins/:id/password
// body: { password }
export const resetSuperAdminPassword = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) return badId(res);

        const { password } = req.body || {};
        if (!password || String(password).length < 6) {
            return res.status(400).json({ success: false, message: "Password kam az kam 6 characters ka ho" });
        }

        const admin = await findSuperAdmin(req.params.id);
        if (!admin) {
            return res.status(404).json({ success: false, message: "Super Admin not found" });
        }

        admin.password = await bcrypt.hash(String(password), 10);
        await admin.save();

        return res.status(200).json({
            success: true,
            message: `${admin.name} ka password badal diya gaya`
        });
    } catch (error) {
        return serverError(res, error);
    }
};

// =======================
// 5. SUPER ADMIN HATAO
// =======================
// DELETE /api/admins/:id
// Jo companies is ne banayi thin woh waisi hi rehti hain
export const deleteSuperAdmin = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) return badId(res);

        const admin = await findSuperAdmin(req.params.id);
        if (!admin) {
            return res.status(404).json({ success: false, message: "Super Admin not found" });
        }

        await admin.deleteOne();

        return res.status(200).json({
            success: true,
            message: `${admin.name} ko hata diya gaya`
        });
    } catch (error) {
        return serverError(res, error);
    }
};