import mongoose from "mongoose";
import CompanyRequest, { REQUEST_STATUSES } from "../models/companyRequest.models.js";
import Company from "../models/company.models.js";
import CompanySubscription from "../models/companySubscription.models.js";
import SubscriptionPlan from "../models/subscriptionPlan.models.js";
import User from "../models/user.models.js";
import { notifyRole, notifyUsers } from "../services/notification.service.js";

// =======================================================================
// FLOW:
// 1. Owner request + message bhejta hai          -> Super Admin ko notification
// 2. Super Admin review karke aage bhejta hai     -> Platform Owner + Owner ko notification
//    (ya reject)                                   -> Owner ko notification
// 3. Platform Owner "haan" karta hai              -> Super Admin + Owner ko notification
//    (ya reject)                                   -> Owner + Super Admin ko notification
// 4. Super Admin company bana deta hai            -> Owner + Platform Owner ko notification
// =======================================================================

// Jab tak inme se koi status ho, owner nai request nahi bhej sakta
const ACTIVE_STATUSES = ["pending_super_admin_review", "pending_owner_approval", "approved_by_owner"];

const serverError = (res, error) =>
    res.status(500).json({
        success: false,
        message: error.message
    });

const badId = (res) => res.status(400).json({ success: false, message: "Invalid request id" });

// =======================
// 1. OWNER — REQUEST BHEJTA HAI (role "owner", company abhi null)
// =======================
// POST /api/company-requests/request
// body: { company_name, business_name, email, phone, requested_plan, message }
export const requestCompany = async (req, res) => {
    try {
        const { company_name, business_name, email, phone, requested_plan, message } = req.body || {};

        if (!company_name || !business_name || !email || !phone || !requested_plan) {
            return res.status(400).json({
                success: false,
                message: "All fields including requested_plan are required"
            });
        }

        if (req.user.company) {
            return res.status(400).json({
                success: false,
                message: "You already have a company"
            });
        }

        const existingActive = await CompanyRequest.findOne({
            requestedBy: req.user.id,
            status: { $in: ACTIVE_STATUSES }
        });
        if (existingActive) {
            return res.status(409).json({
                success: false,
                message: "You already have an active request"
            });
        }

        if (!mongoose.Types.ObjectId.isValid(requested_plan)) {
            return res.status(400).json({ success: false, message: "Invalid plan" });
        }

        const validPlan = await SubscriptionPlan.findOne({ _id: requested_plan, isActive: true });
        if (!validPlan) {
            return res.status(404).json({
                success: false,
                message: "Selected plan not found"
            });
        }

        const request = await CompanyRequest.create({
            requestedBy: req.user.id,
            company_name: company_name.trim(),
            business_name: business_name.trim(),
            email: email.toLowerCase().trim(),
            phone: phone.trim(),
            message: message?.trim(),
            requested_plan
        });

        await notifyRole("super-admin", {
            type: "request_submitted",
            title: "Nai company request",
            message: `${req.user.name} ne "${request.company_name}" ke liye ${validPlan.plan_name} plan ki request bheji hai. Review karein.`,
            link: "/super-admin/requests"
        });

        return res.status(201).json({
            success: true,
            message: "Request submitted — Super Admin will review it",
            request
        });
    } catch (error) {
        return serverError(res, error);
    }
};

// =======================
// 2. OWNER — apni latest request ka status
// =======================
// GET /api/company-requests/my
export const getMyRequest = async (req, res) => {
    try {
        const request = await CompanyRequest.findOne({ requestedBy: req.user.id })
            .sort({ createdAt: -1 })
            .populate("requested_plan", "plan_name price duration_days");

        return res.status(200).json({
            success: true,
            request // koi request na ho to null
        });
    } catch (error) {
        return serverError(res, error);
    }
};

// =======================
// 3. SUPER ADMIN / PLATFORM OWNER — saari requests (status filter + har status ki ginti)
// =======================
// GET /api/company-requests/all?status=pending_super_admin_review
export const getAllRequests = async (req, res) => {
    try {
        const status = String(req.query.status || "").trim();

        if (status && !REQUEST_STATUSES.includes(status)) {
            return res.status(400).json({
                success: false,
                message: `status must be one of: ${REQUEST_STATUSES.join(", ")}`
            });
        }

        const [requests, counts] = await Promise.all([
            CompanyRequest.find(status ? { status } : {})
                .populate("requestedBy", "name email phone")
                .populate("requested_plan", "plan_name price duration_days")
                .populate("reviewedBy", "name")
                .populate("ownerActionBy", "name")
                .populate("createdCompany", "company_name plan_expiry")
                .sort({ createdAt: -1 })
                .limit(200)
                .lean(),
            CompanyRequest.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }])
        ]);

        const byStatus = Object.fromEntries(REQUEST_STATUSES.map((s) => [s, 0]));
        counts.forEach((c) => (byStatus[c._id] = c.count));

        return res.status(200).json({
            success: true,
            count: requests.length,
            counts: byStatus,
            requests
        });
    } catch (error) {
        return serverError(res, error);
    }
};

// =======================
// 4. SUPER ADMIN — review kar ke Platform Owner ko bhejna
// =======================
// PATCH /api/company-requests/:id/forward
// body (optional): { review_note }
export const forwardToPlatformOwner = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) return badId(res);

        const { review_note } = req.body || {};

        const request = await CompanyRequest.findOneAndUpdate(
            { _id: req.params.id, status: "pending_super_admin_review" },
            {
                status: "pending_owner_approval",
                reviewedBy: req.user.id,
                reviewedAt: new Date(),
                review_note: review_note?.trim()
            },
            { new: true }
        );

        if (!request) {
            return res.status(404).json({
                success: false,
                message: "Review ke liye pending request nahi mili"
            });
        }

        await notifyRole("platform-owner", {
            type: "request_forwarded",
            title: "Company request approval ke liye",
            message: `Super Admin ne "${request.company_name}" ki request review kar ke bheji hai.${
                request.review_note ? ` Note: ${request.review_note}` : ""
            }`,
            link: "/platform-owner/requests"
        });
        await notifyUsers([request.requestedBy], {
            type: "general",
            title: "Request review ho gayi",
            message: `"${request.company_name}" ki request Super Admin ne check kar li. Ab final approval ke liye Platform Owner ke paas hai.`,
            link: "/dashboard"
        });

        return res.status(200).json({
            success: true,
            message: "Request forwarded to Platform Owner",
            request
        });
    } catch (error) {
        return serverError(res, error);
    }
};

// =======================
// 5. SUPER ADMIN — review mein hi reject
// =======================
// PATCH /api/company-requests/:id/admin-reject
// body (optional): { rejection_reason }
export const superAdminReject = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) return badId(res);

        const { rejection_reason } = req.body || {};

        const request = await CompanyRequest.findOneAndUpdate(
            { _id: req.params.id, status: "pending_super_admin_review" },
            {
                status: "rejected_by_super_admin",
                reviewedBy: req.user.id,
                reviewedAt: new Date(),
                rejection_reason: rejection_reason?.trim()
            },
            { new: true }
        );

        if (!request) {
            return res.status(404).json({
                success: false,
                message: "Review ke liye pending request nahi mili"
            });
        }

        await notifyUsers([request.requestedBy], {
            type: "request_rejected",
            title: "Request reject ho gayi",
            message: request.rejection_reason
                ? `"${request.company_name}" ki request reject ho gayi. Wajah: ${request.rejection_reason}`
                : `"${request.company_name}" ki request reject ho gayi. Details theek kar ke dobara bhej sakte hain.`,
            link: "/dashboard"
        });

        return res.status(200).json({
            success: true,
            message: "Request rejected",
            request
        });
    } catch (error) {
        return serverError(res, error);
    }
};

// =======================
// 6. PLATFORM OWNER — forwarded requests (purana route, abhi bhi chalta hai)
// =======================
// GET /api/company-requests/pending
export const getPendingRequestsForOwner = async (req, res) => {
    try {
        const requests = await CompanyRequest.find({ status: "pending_owner_approval" })
            .populate("requestedBy", "name email phone")
            .populate("requested_plan", "plan_name price duration_days")
            .populate("reviewedBy", "name")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: requests.length,
            requests
        });
    } catch (error) {
        return serverError(res, error);
    }
};

// =======================
// 7. PLATFORM OWNER — "haan, company bana do"
// =======================
// PATCH /api/company-requests/:id/owner-approve
export const ownerApproveRequest = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) return badId(res);

        const request = await CompanyRequest.findOneAndUpdate(
            { _id: req.params.id, status: "pending_owner_approval" },
            { status: "approved_by_owner", ownerActionBy: req.user.id, ownerActionAt: new Date() },
            { new: true }
        );

        if (!request) {
            return res.status(404).json({
                success: false,
                message: "Pending request not found"
            });
        }

        await notifyRole("super-admin", {
            type: "request_approved",
            title: "Company bana dein",
            message: `Platform Owner ne "${request.company_name}" approve kar di. Ab company bana dein.`,
            link: "/super-admin/requests"
        });
        await notifyUsers([request.requestedBy], {
            type: "request_approved",
            title: "Request approve ho gayi!",
            message: `"${request.company_name}" approve ho gayi. Super Admin jald aapki company bana dega.`,
            link: "/dashboard"
        });

        return res.status(200).json({
            success: true,
            message: "Request approved — Super Admin will create the company",
            request
        });
    } catch (error) {
        return serverError(res, error);
    }
};

// =======================
// 8. PLATFORM OWNER — reject
// =======================
// PATCH /api/company-requests/:id/owner-reject
// body (optional): { rejection_reason }
export const ownerRejectRequest = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) return badId(res);

        // "|| {}" — Reject button bina body ke bhejta hai, tab bhi crash na ho
        const { rejection_reason } = req.body || {};

        const request = await CompanyRequest.findOneAndUpdate(
            { _id: req.params.id, status: "pending_owner_approval" },
            {
                status: "rejected_by_owner",
                ownerActionBy: req.user.id,
                ownerActionAt: new Date(),
                rejection_reason: rejection_reason?.trim()
            },
            { new: true }
        );

        if (!request) {
            return res.status(404).json({
                success: false,
                message: "Pending request not found"
            });
        }

        const text = request.rejection_reason
            ? `"${request.company_name}" ki request reject ho gayi. Wajah: ${request.rejection_reason}`
            : `"${request.company_name}" ki request reject ho gayi.`;

        await notifyUsers([request.requestedBy], {
            type: "request_rejected",
            title: "Request reject ho gayi",
            message: `${text} Aap dobara request bhej sakte hain.`,
            link: "/dashboard"
        });
        await notifyRole("super-admin", {
            type: "request_rejected",
            title: "Platform Owner ne request reject kar di",
            message: text,
            link: "/super-admin/requests"
        });

        return res.status(200).json({
            success: true,
            message: "Request rejected",
            request
        });
    } catch (error) {
        return serverError(res, error);
    }
};

// =======================
// 9. SUPER ADMIN — approved requests (purana route)
// =======================
// GET /api/company-requests/approved
export const getApprovedRequestsForSuperAdmin = async (req, res) => {
    try {
        const requests = await CompanyRequest.find({ status: "approved_by_owner" })
            .populate("requestedBy", "name email phone")
            .populate("requested_plan", "plan_name price duration_days")
            .populate("ownerActionBy", "name")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: requests.length,
            requests
        });
    } catch (error) {
        return serverError(res, error);
    }
};

// =======================
// 10. SUPER ADMIN — company bana ke owner ko access dena
// =======================
// PATCH /api/company-requests/:id/create-company
// body (optional): { plan_override } — agar Super Admin plan badalna chahe
export const createCompanyFromRequest = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) return badId(res);

        const { plan_override } = req.body || {};

        // Pehle request ko atomically "company_created" pe claim karo — taake do baar click
        // karne se do companies na ban jayein. Neeche kuch fail ho to wapas.
        const request = await CompanyRequest.findOneAndUpdate(
            { _id: req.params.id, status: "approved_by_owner" },
            { status: "company_created", superAdminActionBy: req.user.id, superAdminActionAt: new Date() },
            { new: true }
        );

        if (!request) {
            return res.status(404).json({
                success: false,
                message: "Approved request nahi mili (ya company pehle hi ban chuki hai)"
            });
        }

        const rollback = () =>
            CompanyRequest.updateOne(
                { _id: request._id },
                { $set: { status: "approved_by_owner" }, $unset: { superAdminActionBy: 1, superAdminActionAt: 1 } }
            );

        try {
            const owner = await User.findById(request.requestedBy).select("name company");
            if (!owner) {
                await rollback();
                return res.status(404).json({ success: false, message: "Request bhejne wala user nahi mila" });
            }
            if (owner.company) {
                await rollback();
                return res.status(400).json({ success: false, message: "Is user ki company pehle se bani hui hai" });
            }

            const planId = plan_override || request.requested_plan;
            const plan = await SubscriptionPlan.findOne({ _id: planId, isActive: true });
            if (!plan) {
                await rollback();
                return res.status(404).json({ success: false, message: "Plan not found" });
            }

            const plan_expiry = new Date(Date.now() + plan.duration_days * 24 * 60 * 60 * 1000);

            const company = await Company.create({
                company_name: request.company_name,
                business_name: request.business_name,
                email: request.email,
                phone: request.phone,
                plan: plan._id,
                plan_expiry,
                owner: request.requestedBy,
                createdBySuperAdmin: req.user.id
            });

            // User ko company assign karo — isi se owner ko dashboard ka poora access milta hai
            await User.findByIdAndUpdate(request.requestedBy, { company: company._id });

            // Pehli subscription ka history record
            await CompanySubscription.create({
                company: company._id,
                plan: plan._id,
                start_date: new Date(),
                end_date: plan_expiry,
                amount_paid: plan.price,
                type: "initial",
                processedBy: req.user.id
            });

            request.createdCompany = company._id;
            await request.save();

            const expiryText = plan_expiry.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

            await notifyUsers([request.requestedBy], {
                type: "company_created",
                title: "Aapki company ban gayi!",
                message: `"${company.company_name}" tayyar hai. Plan: ${plan.plan_name}, expiry: ${expiryText}. Ab aap poora dashboard use kar sakte hain.`,
                link: "/dashboard"
            });
            await notifyRole("platform-owner", {
                type: "company_created",
                title: "Nai company ban gayi",
                message: `${owner.name} ki company "${company.company_name}" ban gayi (${plan.plan_name}, expiry ${expiryText}).`,
                link: "/platform-owner/companies"
            });

            return res.status(201).json({
                success: true,
                message: "Company created and assigned successfully",
                company,
                request
            });
        } catch (error) {
            await rollback();
            throw error;
        }
    } catch (error) {
        return serverError(res, error);
    }
};