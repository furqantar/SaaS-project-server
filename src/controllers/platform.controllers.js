import Company from "../models/company.models.js";
import CompanyRequest from "../models/companyRequest.models.js";
import CompanySubscription from "../models/companySubscription.models.js";
import SubscriptionPlan from "../models/subscriptionPlan.models.js";
import User from "../models/user.models.js";
import {
    DAY_MS,
    EXPIRING_SOON_DAYS,
    GRACE_PERIOD_DAYS,
    STATUSES,
    daysLeft,
    getCompanyStatus,
    statusToExpiryFilter
} from "../utils/companyStatus.js";

const PLATFORM_ROLES = ["platform-owner", "super-admin"];

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const pctChange = (current, previous) => {
    if (!previous) return current > 0 ? 100 : 0;
    return Math.round(((current - previous) / previous) * 1000) / 10;
};

// =======================
// 1. SAARI COMPANIES KI LIST (Platform Owner / Super Admin)
// =======================
// GET /api/company/all?search=ali&status=active&page=1&limit=20
// status: active | expiring | grace | expired  (khali = sab)
export const getAllCompanies = async (req, res) => {
    try {
        const search = String(req.query.search || "").trim();
        const status = String(req.query.status || "").trim();
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));

        if (status && !STATUSES.includes(status)) {
            return res.status(400).json({
                success: false,
                message: `status must be one of: ${STATUSES.join(", ")}`
            });
        }

        const filter = {};
        const now = new Date();

        if (status) filter.plan_expiry = statusToExpiryFilter(status, now);

        if (search) {
            const rx = new RegExp(escapeRegex(search), "i");
            filter.$or = [{ company_name: rx }, { business_name: rx }, { email: rx }, { phone: rx }];
        }

        const [total, companies] = await Promise.all([
            Company.countDocuments(filter),
            Company.find(filter)
                .populate("owner", "name email phone")
                .populate("plan", "plan_name price duration_days")
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean()
        ]);

        // Har company ke kitne team members hain (owner samet) — ek hi query mein
        const ids = companies.map((c) => c._id);
        const memberCounts = ids.length
            ? await User.aggregate([
                  { $match: { company: { $in: ids } } },
                  { $group: { _id: "$company", count: { $sum: 1 } } }
              ])
            : [];
        const countMap = new Map(memberCounts.map((m) => [String(m._id), m.count]));

        return res.status(200).json({
            success: true,
            page,
            limit,
            total,
            pages: Math.ceil(total / limit),
            companies: companies.map((c) => ({
                ...c,
                status: getCompanyStatus(c.plan_expiry, now),
                days_left: daysLeft(c.plan_expiry, now),
                team_size: countMap.get(String(c._id)) || 0
            }))
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// =======================
// 2. PLATFORM DASHBOARD SUMMARY (Platform Owner / Super Admin)
// =======================
// GET /api/dashboard/platform-summary
export const getPlatformSummary = async (req, res) => {
    try {
        const now = new Date();
        const soon = new Date(now.getTime() + EXPIRING_SOON_DAYS * DAY_MS);
        const graceStart = new Date(now.getTime() - GRACE_PERIOD_DAYS * DAY_MS);

        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const chartStart = new Date(now.getFullYear(), now.getMonth() - 11, 1); // pichle 12 mahine

        const [
            totalCompanies,
            activeCompanies,
            expiringCompanies,
            graceCompanies,
            expiredCompanies,
            newThisMonth,
            inReviewRequests,
            pendingRequests,
            approvedRequests,
            rejectedRequests,
            superAdmins,
            usersByRole,
            revenueTotals,
            companiesByMonth,
            revenueByMonth,
            planDistribution,
            recentCompanies,
            expiringSoonList
        ] = await Promise.all([
            Company.countDocuments(),
            Company.countDocuments({ plan_expiry: { $gt: soon } }),
            Company.countDocuments({ plan_expiry: { $gte: now, $lte: soon } }),
            Company.countDocuments({ plan_expiry: { $lt: now, $gte: graceStart } }),
            Company.countDocuments({ plan_expiry: { $lt: graceStart } }),
            Company.countDocuments({ createdAt: { $gte: monthStart } }),

            CompanyRequest.countDocuments({ status: "pending_super_admin_review" }),
            CompanyRequest.countDocuments({ status: "pending_owner_approval" }),
            CompanyRequest.countDocuments({ status: "approved_by_owner" }),
            CompanyRequest.countDocuments({ status: { $in: ["rejected_by_owner", "rejected_by_super_admin"] } }),
            User.aggregate([
                { $match: { role: "super-admin" } },
                { $group: { _id: null, total: { $sum: 1 }, active: { $sum: { $cond: [{ $ne: ["$isActive", false] }, 1, 0] } } } }
            ]),

            User.aggregate([
                { $match: { role: { $nin: PLATFORM_ROLES } } },
                { $group: { _id: "$role", count: { $sum: 1 } } }
            ]),

            CompanySubscription.aggregate([
                {
                    $group: {
                        _id: null,
                        total: { $sum: "$amount_paid" },
                        this_month: {
                            $sum: { $cond: [{ $gte: ["$createdAt", monthStart] }, "$amount_paid", 0] }
                        },
                        last_month: {
                            $sum: {
                                $cond: [
                                    {
                                        $and: [
                                            { $gte: ["$createdAt", lastMonthStart] },
                                            { $lt: ["$createdAt", monthStart] }
                                        ]
                                    },
                                    "$amount_paid",
                                    0
                                ]
                            }
                        },
                        renewals: { $sum: { $cond: [{ $eq: ["$type", "renewal"] }, 1, 0] } }
                    }
                }
            ]),

            Company.aggregate([
                { $match: { createdAt: { $gte: chartStart } } },
                {
                    $group: {
                        _id: { y: { $year: "$createdAt" }, m: { $month: "$createdAt" } },
                        count: { $sum: 1 }
                    }
                }
            ]),

            CompanySubscription.aggregate([
                { $match: { createdAt: { $gte: chartStart } } },
                {
                    $group: {
                        _id: { y: { $year: "$createdAt" }, m: { $month: "$createdAt" } },
                        revenue: { $sum: "$amount_paid" }
                    }
                }
            ]),

            Company.aggregate([
                { $group: { _id: "$plan", companies: { $sum: 1 } } },
                {
                    $lookup: {
                        from: SubscriptionPlan.collection.name,
                        localField: "_id",
                        foreignField: "_id",
                        as: "plan"
                    }
                },
                { $unwind: { path: "$plan", preserveNullAndEmptyArrays: true } },
                {
                    $project: {
                        _id: 0,
                        plan_id: "$_id",
                        plan_name: { $ifNull: ["$plan.plan_name", "Deleted plan"] },
                        price: "$plan.price",
                        companies: 1
                    }
                },
                { $sort: { companies: -1 } }
            ]),

            Company.find()
                .populate("owner", "name email")
                .populate("plan", "plan_name")
                .sort({ createdAt: -1 })
                .limit(5)
                .lean(),

            Company.find({ plan_expiry: { $gte: graceStart, $lte: soon } })
                .populate("owner", "name email phone")
                .populate("plan", "plan_name")
                .sort({ plan_expiry: 1 })
                .limit(10)
                .lean()
        ]);

        // 12 mahine ka chart — jin mahino mein kuch nahi hua unhe 0 se bharo
        const companyMap = new Map(companiesByMonth.map((r) => [`${r._id.y}-${r._id.m}`, r.count]));
        const revenueMap = new Map(revenueByMonth.map((r) => [`${r._id.y}-${r._id.m}`, r.revenue]));
        const chart = [];
        for (let i = 0; i < 12; i++) {
            const d = new Date(chartStart.getFullYear(), chartStart.getMonth() + i, 1);
            const key = `${d.getFullYear()}-${d.getMonth() + 1}`;
            chart.push({
                label: d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" }),
                new_companies: companyMap.get(key) || 0,
                revenue: revenueMap.get(key) || 0
            });
        }

        const roles = Object.fromEntries(usersByRole.map((r) => [r._id, r.count]));
        const totalUsers = usersByRole.reduce((sum, r) => sum + r.count, 0);
        const rev = revenueTotals[0] || { total: 0, this_month: 0, last_month: 0, renewals: 0 };

        return res.status(200).json({
            success: true,
            companies: {
                total: totalCompanies,
                running: activeCompanies + expiringCompanies, // jin ka plan abhi chal raha hai
                active: activeCompanies,
                expiring_soon: expiringCompanies,
                in_grace: graceCompanies,
                expired: expiredCompanies,
                new_this_month: newThisMonth
            },
            requests: {
                in_review: inReviewRequests, // Super Admin ke review mein
                pending: pendingRequests, // Platform Owner ke approve/reject ke intezar mein
                approved_awaiting_company: approvedRequests, // Super Admin ke company banane ke intezar mein
                rejected: rejectedRequests
            },
            super_admins: {
                total: superAdmins[0]?.total || 0,
                active: superAdmins[0]?.active || 0
            },
            users: {
                total: totalUsers,
                by_role: {
                    owner: roles.owner || 0,
                    manager: roles.manager || 0,
                    cashier: roles.cashier || 0,
                    helper: roles.helper || 0,
                    "floor-helper": roles["floor-helper"] || 0
                }
            },
            revenue: {
                total: rev.total,
                this_month: rev.this_month,
                last_month: rev.last_month,
                change: pctChange(rev.this_month, rev.last_month),
                renewals: rev.renewals
            },
            chart,
            plan_distribution: planDistribution,
            recent_companies: recentCompanies.map((c) => ({
                ...c,
                status: getCompanyStatus(c.plan_expiry, now),
                days_left: daysLeft(c.plan_expiry, now)
            })),
            expiring_soon: expiringSoonList.map((c) => ({
                ...c,
                status: getCompanyStatus(c.plan_expiry, now),
                days_left: daysLeft(c.plan_expiry, now)
            }))
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};