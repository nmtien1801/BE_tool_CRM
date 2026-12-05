import "dotenv/config";
import express from "express";
import configCORS from "./config/cors";
import cookieParser from "cookie-parser";

// Routers
import authApi from "./router/authApi";
import customerApi from "./router/customerApi";
import PurchaseHistoryApi from "./router/purchaseHistoryApi";
import ecosystemApi from "./router/ecosystemApi";
import expenseApi from "./router/expenseApi.js";
import dashboardApi from "./router/dashboardApi.js";
import debtApi from "./router/debtApi.js";

const app = express();

// ==========================================
// 2. CÁC CẤU HÌNH MIDDLEWARE & FILE TĨNH THÔNG THƯỜNG
// ==========================================
configCORS(app);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// ==========================================
// 3. KHAI BÁO CÁC ROUTER HỆ THỐNG
// ==========================================
authApi(app);
PurchaseHistoryApi(app);
customerApi(app);
ecosystemApi(app);
expenseApi(app);
debtApi(app);
dashboardApi(app);

// ==========================================
// 4. KHỞI CHẠY SERVER
// ==========================================
const PORT = process.env.PORT || 8081;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
