import db from "../models/index";
import crypto from "crypto";
import { refreshCustomerPurchaseCount } from "../service/purchaseCountService";

const normalizeBoolean = (value, defaultValue = false) => {
  if (value === undefined || value === null) return defaultValue;
  if (typeof value === "string") {
    return ["true", "1", "yes", "on"].includes(value.toLowerCase());
  }
  return Boolean(value);
};

// Hàm phụ trợ: Lấy họ tên thật (fullName) từ username hoặc id của nhân sự
const getStaffFullName = async (staffIdentifier) => {
  if (!staffIdentifier) return "";
  try {
    const staff = await db.User.findOne({
      where: {
        // Tìm kiếm linh hoạt, chấp nhận FE truyền lên id hoặc username của nhân viên
        [db.Sequelize.Op.or]: [
          { id: isNaN(staffIdentifier) ? -1 : Number(staffIdentifier) },
          { username: staffIdentifier },
        ],
      },
      attributes: ["fullName"],
    });
    return staff ? staff.fullName : staffIdentifier; // Nếu tìm thấy thì trả về tên thật, không thì giữ nguyên chuỗi gốc
  } catch (error) {
    console.error("Lỗi khi tìm tên nhân viên:", error);
    return staffIdentifier;
  }
};

// 1. GET: Lấy lịch sử mua hàng theo mã khách hàng truyền qua Query Params
const getPurchaseHistoryByCustomerId = async (req, res) => {
  try {
    const { customerId } = req.query;

    if (!customerId) {
      return res.status(400).json({
        EM: "Thiếu tham số customerId bắt buộc!",
        EC: -1,
        DT: [],
      });
    }

    // Lấy danh sách lịch sử mua hàng (Lúc này consultant và careStaff đã là tên thật sẵn trong DB)
    const histories = await db.PurchaseHistory.findAll({
      where: { customerId: customerId },
      include: [
        {
          model: db.Debt,
          as: "debtPayments",
          attributes: ["id", "type", "date", "amount"],
          where: { type: "thu" },
          required: false,
        },
      ],
      order: [["date", "DESC"]],
    });

    return res.status(200).json({
      EM: "Tải toàn bộ lịch sử giao dịch mua hàng thành công!",
      EC: 0,
      DT: histories,
    });
  } catch (error) {
    console.error("Lỗi getPurchaseHistoryByCustomerId BE:", error);
    return res.status(500).json({
      EM: "Lỗi máy chủ không thể đọc danh sách đơn hàng",
      EC: -1,
      DT: [],
    });
  }
};

// 2. POST: Tạo mới lịch sử mua hàng gắn với mã khách hàng truyền trong Body
const createPurchaseHistory = async (req, res) => {
  try {
    const {
      id,
      customerId,
      date,
      consultant,
      careStaff,
      behaviorMetric,
      isCared,
      statusCare,
      receivableDebt,
      ads,
      ...historyData
    } = req.body;

    if (!customerId) {
      return res
        .status(400)
        .json({ EM: "Thiếu customerId!", EC: -1, DT: null });
    }

    const normalizedReceivableDebt =
      receivableDebt === undefined ? 0 : Number(receivableDebt);
    if (!Number.isFinite(normalizedReceivableDebt) || normalizedReceivableDebt < 0) {
      return res.status(400).json({
        EM: "Công nợ phải thu phải là số không âm.",
        EC: -1,
        DT: null,
      });
    }

    // 🛡️ TỰ SINH CHUỖI ID DẠNG UUID
    const customId = crypto.randomUUID();

    let validDate = null;
    if (date !== undefined && date !== null && String(date).trim() !== "") {
      if (date === "Invalid date" || isNaN(Date.parse(date))) {
        return res.status(400).json({
          EM: "Ngày mua hàng không hợp lệ.",
          EC: -1,
          DT: null,
        });
      }
      validDate = date;
    }

    // 🛠️ ĐÃ SỬA: Chuyển đổi ID/Username từ Frontend thành Họ và tên thật trước khi lưu
    const consultantName = await getStaffFullName(consultant);
    const careStaffName = await getStaffFullName(careStaff);

    const newHistory = await db.PurchaseHistory.create({
      ...historyData,
      id: customId,
      customerId,
      date: validDate,
      consultant: consultantName, // Lưu trực tiếp Họ và tên chữ
      careStaff: careStaffName, // Lưu trực tiếp Họ và tên chữ
      receivableDebt: normalizedReceivableDebt,
      behaviorMetric: behaviorMetric ?? null,
      isCared: Boolean(isCared),
      statusCare: statusCare ?? null,
      ads: normalizeBoolean(ads),
    });

    await refreshCustomerPurchaseCount(customerId);

    return res
      .status(200)
      .json({ EM: "Thêm đơn thành công!", EC: 0, DT: newHistory });
  } catch (error) {
    console.error("Lỗi createPurchaseHistory BE:", error);
    return res.status(500).json({ EM: "Lỗi máy chủ", EC: -1, DT: null });
  }
};

// 3. PUT: Cập nhật chi tiết đơn mua hàng theo historyId nằm trên URL Params
const updatePurchaseHistory = async (req, res) => {
  try {
    const { historyId } = req.params;
    const {
      consultant,
      careStaff,
      behaviorMetric,
      isCared,
      statusCare,
      receivableDebt,
      ads,
      ...updateData
    } = req.body;

    if (receivableDebt !== undefined) {
      const normalizedReceivableDebt = Number(receivableDebt);
      if (!Number.isFinite(normalizedReceivableDebt) || normalizedReceivableDebt < 0) {
        return res.status(400).json({
          EM: "Công nợ phải thu phải là số không âm.",
          EC: -1,
          DT: null,
        });
      }
      updateData.receivableDebt = normalizedReceivableDebt;
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "date")) {
      const date = updateData.date;
      if (date === null || String(date).trim() === "") {
        updateData.date = null;
      } else if (date === "Invalid date" || isNaN(Date.parse(date))) {
        return res.status(400).json({
          EM: "Ngày mua hàng không hợp lệ.",
          EC: -1,
          DT: null,
        });
      }
    }

    // Chuẩn bị object chứa các trường cần update công khai
    const payloadUpdate = { ...updateData };

    // 🛠️ ĐÃ SỬA: Nếu trong body chỉnh sửa có thay đổi nhân sự, cập nhật tên chữ mới
    if (consultant !== undefined) {
      payloadUpdate.consultant = await getStaffFullName(consultant);
    }
    if (careStaff !== undefined) {
      payloadUpdate.careStaff = await getStaffFullName(careStaff);
    }
    if (behaviorMetric !== undefined) {
      payloadUpdate.behaviorMetric = behaviorMetric;
    }
    if (isCared !== undefined) {
      payloadUpdate.isCared = Boolean(isCared);
    }
    if (statusCare !== undefined) {
      payloadUpdate.statusCare = statusCare;
    }
    if (ads !== undefined) {
      payloadUpdate.ads = normalizeBoolean(ads);
    }

    await db.PurchaseHistory.update(payloadUpdate, {
      where: { id: historyId },
    });

    const history = await db.PurchaseHistory.findByPk(historyId);
    if (history) {
      await refreshCustomerPurchaseCount(history.customerId);
    }

    return res.status(200).json({
      EM: "Cập nhật chi tiết đơn mua hàng thành công!",
      EC: 0,
      DT: "",
    });
  } catch (error) {
    console.error("Lỗi updatePurchaseHistory BE:", error);
    return res.status(500).json({
      EM: "Không thể chỉnh sửa lịch sử mua hàng",
      EC: -1,
      DT: null,
    });
  }
};

// 4. DELETE: Xóa bản ghi đơn mua hàng theo historyId nằm trên URL Params
const deletePurchaseHistory = async (req, res) => {
  try {
    const { historyId } = req.params;

    const history = await db.PurchaseHistory.findByPk(historyId);
    if (!history) {
      return res
        .status(404)
        .json({ EM: "Không tìm thấy đơn hàng cần xóa", EC: 1, DT: null });
    }

    await db.PurchaseHistory.destroy({
      where: { id: historyId },
    });

    await refreshCustomerPurchaseCount(history.customerId);

    return res.status(200).json({
      EM: "Xóa bản ghi đơn mua hàng thành công!",
      EC: 0,
      DT: "",
    });
  } catch (error) {
    console.error("Lỗi deletePurchaseHistory BE:", error);
    return res.status(500).json({
      EM: "Không thể loại bỏ lịch sử mua hàng",
      EC: -1,
      DT: null,
    });
  }
};

export default {
  getPurchaseHistoryByCustomerId,
  createPurchaseHistory,
  updatePurchaseHistory,
  deletePurchaseHistory,
};
