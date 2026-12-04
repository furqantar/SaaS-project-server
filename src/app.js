import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import authRoutes from "./routes/auth.routes.js";
import userRoutes from "./routes/user.routes.js";
import companyRoutes from "./routes/company.routes.js";
import teamRoutes from "./routes/team.routes.js";
import categoryRoutes from "./routes/category.routes.js";
import productRoutes from "./routes/product.routes.js";
import supplierRoutes from "./routes/supplier.routes.js";
import customerRoutes from "./routes/customer.routes.js";
import purchaseRoutes from "./routes/purchase.routes.js";
import purchaseItemRoutes from "./routes/purchaseItem.routes.js";
import saleRoutes from "./routes/sale.routes.js";
import saleItemRoutes from "./routes/saleItem.routes.js";
import aiRoutes from "./routes/ai.routes.js";
import subscriptionPlanRoutes from "./routes/subscriptionPlan.routes.js";
import companyRequestRoutes from "./routes/companyRequest.routes.js";
import subscriptionRoutes from "./routes/subscription.routes.js";
import whatsappRoutes from "./routes/whatsapp.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import adminRoutes from "./routes/admin.routes.js";

const app = express();

// Frontend (Next.js, localhost:3000) ko backend se cookies ke sath baat
// karne dene ke liye CORS allow karna zaroori hai — warna browser block kar dega
app.use(cors({
    origin: "http://localhost:3000",
    credentials: true
}));

app.use(express.json());
app.use(cookieParser());

app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "SaaS Inventory Server is running"
    });
});

// AUTH & USER //
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);

// COMPANY //
app.use("/api/company", companyRoutes);

// TEAM (invite system) //
app.use("/api/team", teamRoutes);

// CATEGORY //
app.use("/api/category", categoryRoutes);

// PRODUCT //
app.use("/api/products", productRoutes);

// SUPPLIER //
app.use("/api/suppliers", supplierRoutes);

// CUSTOMER //
app.use("/api/customers", customerRoutes);

// PURCHASE //
app.use("/api/purchases", purchaseRoutes);

// PURCHASE ITEMS //
app.use("/api/purchase-items", purchaseItemRoutes);

// SALE //
app.use("/api/sales", saleRoutes);

// SALE ITEMS //
app.use("/api/sale-items", saleItemRoutes);

// AI COPILOT //
app.use("/api/ai", aiRoutes);

// SUBSCRIPTION PLANS //
app.use("/api/plans", subscriptionPlanRoutes);

// COMPANY REQUESTS (approval workflow) //
app.use("/api/company-requests", companyRequestRoutes);

// SUBSCRIPTIONS (renewal/recharge) //
app.use("/api/subscriptions", subscriptionRoutes);

// WHATSAPP (per-company connect) //
app.use("/api/whatsapp", whatsappRoutes);

// DASHBOARD (SUMMARY & ALERTS) //
app.use("/api/dashboard", dashboardRoutes);

// NOTIFICATIONS (bell icon) //
app.use("/api/notifications", notificationRoutes);

// SUPER ADMINS (sirf Platform Owner manage karta hai) //
app.use("/api/admins", adminRoutes);


export default app;