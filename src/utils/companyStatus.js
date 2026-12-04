// Company ke subscription ka status — auth.middleware.js wali grace period ke mutabiq
// active   : plan abhi chal raha hai
// expiring : plan chal raha hai lekin EXPIRING_SOON_DAYS ke andar khatam ho jayega
// grace    : plan expire ho chuka, lekin grace period mein login abhi chal raha hai
// expired  : grace period bhi khatam — account lock

export const DAY_MS = 24 * 60 * 60 * 1000;
export const GRACE_PERIOD_DAYS = 2; // auth.middleware.js ke saath same rakhein
export const EXPIRING_SOON_DAYS = 7;

export const STATUSES = ["active", "expiring", "grace", "expired"];

export const getCompanyStatus = (planExpiry, now = new Date()) => {
    if (!planExpiry) return "expired";

    const expiry = new Date(planExpiry).getTime();
    const t = now.getTime();

    if (t <= expiry) {
        return expiry - t <= EXPIRING_SOON_DAYS * DAY_MS ? "expiring" : "active";
    }
    if (t <= expiry + GRACE_PERIOD_DAYS * DAY_MS) return "grace";
    return "expired";
};

export const daysLeft = (planExpiry, now = new Date()) => {
    if (!planExpiry) return 0;
    return Math.ceil((new Date(planExpiry).getTime() - now.getTime()) / DAY_MS);
};

// Status ke hisaab se Mongo filter (plan_expiry pe) — taake filtering DB mein ho, memory mein nahi
export const statusToExpiryFilter = (status, now = new Date()) => {
    const t = now.getTime();
    const soon = new Date(t + EXPIRING_SOON_DAYS * DAY_MS);
    const graceStart = new Date(t - GRACE_PERIOD_DAYS * DAY_MS);

    switch (status) {
        case "active":
            return { $gt: soon };
        case "expiring":
            return { $gte: now, $lte: soon };
        case "grace":
            return { $lt: now, $gte: graceStart };
        case "expired":
            return { $lt: graceStart };
        default:
            return null;
    }
};