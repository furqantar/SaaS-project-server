import CompanyRequest from "../models/companyRequest.models.js";
import Company from "../models/company.models.js";
import CompanySubscription from "../models/companySubscription.models.js";
import SubscriptionPlan from "../models/subscriptionPlan.models.js";
import User from "../models/user.models.js";

// =======================
// 1. USER REQUESTS A COMPANY (logged in "owner" role, company abhi null hai)
// =======================
// POST /api/company-requests/request
export const requestCompany = async (req, res) => {
    try {
        const { company_name, business_name, email, phone, requested_plan } = req.body || {};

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

        // Pending ya approved request ke dauran doosri request nahi bheji ja sakti
        const existingActive = await CompanyRequest.findOne({
            requestedBy: req.user.id,
            status: { $in: ["pending_owner_approval", "approved_by_owner"] }
        });
        if (existingActive) {
            return res.status(409).json({
                success: false,
                message: "You already have an active request"
            });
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
            requested_plan
        });

        return res.status(201).json({
            success: true,
            message: "Company request submitted — waiting for owner's approval",
            request
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// 2. PLATFORM OWNER — pending requests dekhe (notification jaisa)
// =======================
// GET /api/company-requests/pending
export const getPendingRequestsForOwner = async (req, res) => {
    try {
        const requests = await CompanyRequest.find({ status: "pending_owner_approval" })
            .populate("requestedBy", "name email phone")
            .populate("requested_plan", "plan_name price duration_days")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: requests.length,
            requests
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// 3. PLATFORM OWNER — approve karta hai
// =======================
// PATCH /api/company-requests/:id/owner-approve
export const ownerApproveRequest = async (req, res) => {
    try {
        const request = await CompanyRequest.findOne({
            _id: req.params.id,
            status: "pending_owner_approval"
        });

        if (!request) {
            return res.status(404).json({
                success: false,
                message: "Pending request not found"
            });
        }

        request.status = "approved_by_owner";
        request.ownerActionBy = req.user.id;
        request.ownerActionAt = new Date();
        await request.save();

        return res.status(200).json({
            success: true,
            message: "Request approved — now waiting for Super Admin to create the company",
            request
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// 4. PLATFORM OWNER — reject karta hai
// =======================
// PATCH /api/company-requests/:id/owner-reject
// body (optional): { rejection_reason }
export const ownerRejectRequest = async (req, res) => {
    try {
        // "|| {}" — UI ka Reject button bina body ke bhejta hai, tab bhi crash na ho
        const { rejection_reason } = req.body || {};

        const request = await CompanyRequest.findOne({
            _id: req.params.id,
            status: "pending_owner_approval"
        });

        if (!request) {
            return res.status(404).json({
                success: false,
                message: "Pending request not found"
            });
        }

        request.status = "rejected_by_owner";
        request.ownerActionBy = req.user.id;
        request.ownerActionAt = new Date();
        request.rejection_reason = rejection_reason?.trim();
        await request.save();

        return res.status(200).json({
            success: true,
            message: "Request rejected",
            request
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// 5. SUPER ADMIN — Owner-approved requests dekhe (notification jaisa)
// =======================
// GET /api/company-requests/approved
export const getApprovedRequestsForSuperAdmin = async (req, res) => {
    try {
        const requests = await CompanyRequest.find({ status: "approved_by_owner" })
            .populate("requestedBy", "name email phone")
            .populate("requested_plan", "plan_name price duration_days")
            .sort({ createdAt: -1 });

        return res.status(200).json({
            success: true,
            count: requests.length,
            requests
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// 6. SUPER ADMIN — Company banata hai aur user ko assign karta hai
// =======================
// PATCH /api/company-requests/:id/create-company
// body (optional): { plan_override } — agar Super Admin plan badalna chahe
export const createCompanyFromRequest = async (req, res) => {
    try {
        // "|| {}" — ab body khali ho tab bhi crash nahi hoga
        const { plan_override } = req.body || {};

        const request = await CompanyRequest.findOne({
            _id: req.params.id,
            status: "approved_by_owner"
        });

        if (!request) {
            return res.status(404).json({
                success: false,
                message: "Owner-approved request not found"
            });
        }

        const planId = plan_override || request.requested_plan;
        const plan = await SubscriptionPlan.findOne({ _id: planId, isActive: true });

        if (!plan) {
            return res.status(404).json({
                success: false,
                message: "Plan not found"
            });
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

        // User ko company assign karo
        await User.findByIdAndUpdate(request.requestedBy, { company: company._id });

        // Pehli subscription ka history record bhi bana do
        await CompanySubscription.create({
            company: company._id,
            plan: plan._id,
            start_date: new Date(),
            end_date: plan_expiry,
            amount_paid: plan.price,
            type: "initial",
            processedBy: req.user.id
        });

        request.status = "company_created";
        request.superAdminActionBy = req.user.id;
        request.superAdminActionAt = new Date();
        request.createdCompany = company._id;
        await request.save();

        return res.status(201).json({
            success: true,
            message: "Company created and assigned successfully",
            company,
            request
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// 7. OWNER — apni latest request ka status dekhe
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
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};