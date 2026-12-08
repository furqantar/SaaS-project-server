import crypto from "crypto";
import bcrypt from "bcrypt";
import Company from "../models/company.models.js";
import CompanySubscription from "../models/companySubscription.models.js";
import SubscriptionPlan from "../models/subscriptionPlan.models.js";
import User from "../models/user.models.js";
import Product from "../models/product.models.js";
import RenewalRequest from "../models/renewalRequest.models.js";
import { notifyRole, notifyUsers } from "../services/notification.service.js";
import mongoose from "mongoose";
import { daysLeft, getCompanyStatus } from "../utils/companyStatus.js";
import { featuresFromPlan } from "../utils/planFeatures.js";

// =======================
// RENEW / RECHARGE SUBSCRIPTION (Super Admin process karta hai)
// =======================
// PATCH /api/subscriptions/:companyId/renew
// body: { plan (optional — plan change/upgrade ke liye), amount_paid }
export const renewSubscription = async (req, res) => {
    try {
        const { plan, amount_paid } = req.body;

        if (amount_paid === undefined) {
            return res.status(400).json({
                success: false,
                message: "amount_paid is required"
            });
        }

        const company = await Company.findById(req.params.companyId);
        if (!company) {
            return res.status(404).json({
                success: false,
                message: "Company not found"
            });
        }

        // Agar naya plan diya hai to wahi use karo, warna company ka current plan
        const planId = plan || company.plan;
        const subscriptionPlan = await SubscriptionPlan.findOne({ _id: planId, isActive: true });

        if (!subscriptionPlan) {
            return res.status(404).json({
                success: false,
                message: "Plan not found"
            });
        }

        const now = new Date();
        // Agar purana plan abhi expire nahi hua, to naye din uske baad se add hote hain
        // (jaisa bache hue din waste na hon), warna aaj se count start hota hai
        const startFrom = company.plan_expiry && company.plan_expiry > now ? company.plan_expiry : now;
        const new_expiry = new Date(startFrom.getTime() + subscriptionPlan.duration_days * 24 * 60 * 60 * 1000);

        // Company update karo
        company.plan = subscriptionPlan._id;
        company.plan_expiry = new_expiry;
        await company.save();

        // History log banao
        await CompanySubscription.create({
            company: company._id,
            plan: subscriptionPlan._id,
            start_date: now,
            end_date: new_expiry,
            amount_paid,
            type: "renewal",
            processedBy: req.user.id
        });

        // Pending renew/upgrade darkhwast poori ho gayi
        await RenewalRequest.updateMany({ company: company._id, status: "pending" }, { status: "completed" });
        await notifyUsers([company.owner], {
            type: "general",
            title: "Plan renew ho gaya",
            message: `Aap ka "${subscriptionPlan.plan_name}" plan ${new_expiry.toDateString()} tak chalu hai.`,
            link: "/dashboard/subscription"
        });

        // Security: har recharge pe company owner ka naya password generate karo
        const newPassword = crypto.randomBytes(6).toString("hex"); // e.g. "a1b2c3d4e5f6"
        const hashedPassword = await bcrypt.hash(newPassword, 10);

        await User.findByIdAndUpdate(company.owner, { password: hashedPassword });

        // TODO: Yahan naya password email/SMS se bhejna hai (abhi email system nahi laga isliye
        // response mein bhej rahe hain — dev/testing ke liye)

        return res.status(200).json({
            success: true,
            message: "Subscription renewed successfully. New password generated for company owner.",
            new_plan_expiry: new_expiry,
            new_password_for_owner: newPassword
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// GET MY SUBSCRIPTION STATUS (Company Owner dekhe)
// =======================
export const getMySubscriptionStatus = async (req, res) => {
    try {
        const company = await Company.findOne(
            req.user.company ? { _id: req.user.company } : { owner: req.user.id }
        ).populate("plan", "plan_name price duration_days max_users max_products features");

        if (!company) {
            return res.status(404).json({
                success: false,
                message: "No company found"
            });
        }

        const now = new Date();
        const status = getCompanyStatus(company.plan_expiry, now);

        const [history, teamSize, productCount, pendingRequest] = await Promise.all([
            CompanySubscription.find({ company: company._id })
                .populate("plan", "plan_name price")
                .sort({ createdAt: -1 })
                .limit(10)
                .lean(),
            User.countDocuments({ company: company._id, isActive: { $ne: false } }),
            Product.countDocuments({ company: company._id, isActive: true }),
            RenewalRequest.findOne({ company: company._id, status: "pending" }).populate("plan", "plan_name price duration_days").lean()
        ]);

        return res.status(200).json({
            success: true,
            company: {
                _id: company._id,
                company_name: company.company_name,
                business_name: company.business_name,
                email: company.email,
                phone: company.phone,
                createdAt: company.createdAt
            },
            plan: company.plan,
            plan_expiry: company.plan_expiry,
            started_at: history[history.length - 1]?.start_date || company.createdAt,
            status, // active | expiring | grace | expired
            days_left: daysLeft(company.plan_expiry, now),
            is_expired: company.plan_expiry < now,
            team_size: teamSize,
            usage: {
                users: teamSize,
                max_users: company.plan?.max_users || null,
                products: productCount,
                max_products: company.plan?.max_products || null
            },
            pending_request: pendingRequest,
            features: featuresFromPlan(company.plan), // { ai, whatsapp } — sidebar lock ke liye
            history
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// GET SUBSCRIPTION HISTORY (Super Admin — kisi bhi company ki)
// =======================
export const getSubscriptionHistory = async (req, res) => {
    try {
        const history = await CompanySubscription.find({ company: req.params.companyId })
            .populate("plan", "plan_name price")
            .populate("processedBy", "name")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: history.length,
            history
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// RENEW / UPGRADE KI DARKHWAST (Owner)
// =======================
// POST /api/subscriptions/request   body: { plan, note }
export const requestRenewal = async (req, res) => {
    try {
        const { plan } = req.body;
        const note = typeof req.body.note === "string" ? req.body.note.trim().slice(0, 500) : undefined;

        if (!req.user.company) {
            return res.status(400).json({ success: false, message: "Please create a company first" });
        }
        if (!plan || !mongoose.isValidObjectId(plan)) {
            return res.status(400).json({ success: false, message: "Plan chunein" });
        }

        const [company, newPlan] = await Promise.all([
            Company.findById(req.user.company).populate("plan", "price plan_name"),
            SubscriptionPlan.findOne({ _id: plan, isActive: true })
        ]);

        if (!company) return res.status(404).json({ success: false, message: "Company nahi mili" });
        if (!newPlan) return res.status(404).json({ success: false, message: "Plan nahi mila" });

        const existing = await RenewalRequest.findOne({ company: company._id, status: "pending" });
        if (existing) {
            return res.status(409).json({ success: false, message: "Aap ki ek darkhwast pehle se pending hai. Pehle us ko cancel karein." });
        }

        const currentId = String(company.plan?._id || "");
        const type =
            currentId === String(newPlan._id)
                ? "renewal"
                : newPlan.price >= (company.plan?.price || 0)
                ? "upgrade"
                : "downgrade";

        // Downgrade pe check: abhi ki team/products naye plan mein aate hain?
        if (type === "downgrade") {
            const [users, products] = await Promise.all([
                User.countDocuments({ company: company._id, isActive: { $ne: false } }),
                Product.countDocuments({ company: company._id, isActive: true })
            ]);
            if (users > newPlan.max_users || products > newPlan.max_products) {
                return res.status(400).json({
                    success: false,
                    message: `"${newPlan.plan_name}" mein ${newPlan.max_users} log aur ${newPlan.max_products} products ki jagah hai. Aap ke paas ${users} log aur ${products} products hain.`
                });
            }
        }

        const request = await RenewalRequest.create({
            company: company._id,
            plan: newPlan._id,
            type,
            note,
            requestedBy: req.user._id
        });

        const label = type === "renewal" ? "renew" : type;
        await notifyRole(["super-admin"], {
            type: "general",
            title: `Plan ${label} ki darkhwast`,
            message: `"${company.company_name}" ne "${newPlan.plan_name}" (Rs ${newPlan.price}) ${label} karne ki darkhwast di hai.${note ? ` Note: ${note}` : ""}`,
            link: "/super-admin"
        });

        return res.status(201).json({
            success: true,
            message: "Darkhwast Super Admin ko bhej di gayi. Payment ke baad plan chalu ho jayega.",
            request
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

// =======================
// DARKHWAST CANCEL (Owner)
// =======================
// DELETE /api/subscriptions/request
export const cancelRenewalRequest = async (req, res) => {
    try {
        const request = await RenewalRequest.findOneAndUpdate(
            { company: req.user.company, status: "pending" },
            { status: "cancelled" },
            { new: true }
        );

        if (!request) return res.status(404).json({ success: false, message: "Koi pending darkhwast nahi" });

        return res.status(200).json({ success: true, message: "Darkhwast cancel ho gayi" });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};