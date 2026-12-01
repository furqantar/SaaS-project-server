import SubscriptionPlan from "../models/subscriptionPlan.models.js";

// =======================
// CREATE PLAN
// =======================
export const createPlan = async (req, res) => {
    try {
        const { plan_name, price, duration_days, max_users, max_products, features } = req.body;

        if (!plan_name || price === undefined || !duration_days) {
            return res.status(400).json({
                success: false,
                message: "plan_name, price and duration_days are required"
            });
        }

        const plan = await SubscriptionPlan.create({
            plan_name: plan_name.trim(),
            price,
            duration_days,
            max_users,
            max_products,
            features
        });

        return res.status(201).json({
            success: true,
            message: "Plan created successfully",
            plan
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// GET ALL PLANS (public — naye user ko signup/request ke waqt dikhni chahiye)
// =======================
export const getPlans = async (req, res) => {
    try {
        const plans = await SubscriptionPlan.find({ isActive: true }).sort({ price: 1 });

        return res.status(200).json({
            success: true,
            count: plans.length,
            plans
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// UPDATE PLAN
// =======================
export const updatePlan = async (req, res) => {
    try {
        const { plan_name, price, duration_days, max_users, max_products, features } = req.body;

        const plan = await SubscriptionPlan.findById(req.params.id);
        if (!plan) {
            return res.status(404).json({ success: false, message: "Plan not found" });
        }

        if (plan_name) plan.plan_name = plan_name.trim();
        if (price !== undefined) plan.price = price;
        if (duration_days !== undefined) plan.duration_days = duration_days;
        if (max_users !== undefined) plan.max_users = max_users;
        if (max_products !== undefined) plan.max_products = max_products;
        if (features !== undefined) plan.features = features;

        await plan.save();

        return res.status(200).json({
            success: true,
            message: "Plan updated successfully",
            plan
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};


// =======================
// DELETE PLAN (soft delete)
// =======================
export const deletePlan = async (req, res) => {
    try {
        const plan = await SubscriptionPlan.findByIdAndUpdate(
            req.params.id,
            { isActive: false },
            { new: true }
        );

        if (!plan) {
            return res.status(404).json({ success: false, message: "Plan not found" });
        }

        return res.status(200).json({
            success: true,
            message: "Plan deleted successfully"
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};