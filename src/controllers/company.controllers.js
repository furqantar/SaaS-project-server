import Company from "../models/company.models.js";

// =======================
// GET MY COMPANY (owner apni company dekhta hai — plan/expiry samet)
// =======================
// NOTE: Company create karna ab is controller ka kaam nahi hai — wo
// companyRequest.controllers.js se, approval workflow ke through hota hai
// (owner request -> platform-owner approve -> super-admin create).
export const getMyCompany = async (req, res) => {
    try {
        const company = await Company.findOne({ owner: req.user.id })
            .populate("plan", "plan_name price duration_days max_users max_products features");

        if (!company) {
            return res.status(404).json({
                success: false,
                message: "No company found — you may need to submit a company request first"
            });
        }

        return res.status(200).json({
            success: true,
            company
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: "Something went wrong",
            error: error.message
        });
    }
};