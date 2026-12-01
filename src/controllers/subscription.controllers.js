import crypto from "crypto";
import bcrypt from "bcrypt";
import Company from "../models/company.models.js";
import CompanySubscription from "../models/companysubscription.models.js";
import SubscriptionPlan from "../models/subscriptionplan.models.js";
import User from "../models/user.models.js";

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
        const company = await Company.findOne({ owner: req.user.id })
            .populate("plan", "plan_name price duration_days max_users max_products features");

        if (!company) {
            return res.status(404).json({
                success: false,
                message: "No company found"
            });
        }

        const now = new Date();
        const isExpired = company.plan_expiry < now;

        return res.status(200).json({
            success: true,
            plan: company.plan,
            plan_expiry: company.plan_expiry,
            is_expired: isExpired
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