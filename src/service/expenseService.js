import db from "../models/index.js";

const ECOSYSTEMS = ["CMIC_STUDIO", "CMIC_MEDIA", "CHUNG"];
const CATEGORIES = [
  "Nhân sự",
  "Sản phẩm",
  "Marketing",
  "Kế toán",
  "Vận chuyển",
  "Văn phòng",
  "Tài nguyên",
  "Hoàn tiền",
  "Đầu tư",
  "Khác",
];
const EXPENSE_TYPES = ["Cố định", "Biến đổi", "Phát sinh"];
const PAYMENT_METHODS = ["Chuyển khoản", "Tiền mặt", "Trả sau"];
const STATUSES = ["Đang về", "Tồn kho", "Đã bán", "N/A"];
const MAX_MONEY = 9999999999999.99;
const MAX_QUANTITY = 999999999;
const MAX_DAYS = 2147483647;

const isValidDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const parsedDate = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsedDate.getTime()) &&
    parsedDate.toISOString().slice(0, 10) === value
  );
};

const parseNumber = (value) => {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number(value);
  return Number.NaN;
};

const validateExpense = (data, hasPayablePayments = false) => {
  const errors = [];
  if (!ECOSYSTEMS.includes(data.ecosystem))
    errors.push("Hệ sinh thái không hợp lệ.");
  if (typeof data.expenseName !== "string" || !data.expenseName.trim())
    errors.push("Tên chi phí là bắt buộc.");
  if (!CATEGORIES.includes(data.category))
    errors.push("Hạng mục không hợp lệ.");
  if (
    !Number.isFinite(data.unitCost) ||
    data.unitCost < 0 ||
    data.unitCost > MAX_MONEY
  ) {
    errors.push("Chi phí đơn phải là số không âm và không vượt quá giới hạn.");
  } else if (
    Math.abs(data.unitCost * 100 - Math.round(data.unitCost * 100)) > 0.0001
  ) {
    errors.push("Chi phí đơn tối đa 2 chữ số thập phân.");
  }
  if (
    !Number.isFinite(data.quantity) ||
    data.quantity <= 0 ||
    data.quantity > MAX_QUANTITY
  ) {
    errors.push("Số lượng phải lớn hơn 0 và không vượt quá giới hạn.");
  } else if (
    Math.abs(data.quantity * 1000 - Math.round(data.quantity * 1000)) > 0.0001
  ) {
    errors.push("Số lượng tối đa 3 chữ số thập phân.");
  }
  const hasPayableDebt =
    data.isPayable || data.payableAmount > 0 || hasPayablePayments;
  const totalCost = hasPayableDebt
    ? 0
    : Math.round(data.unitCost * data.quantity * 100) / 100;
  if (!Number.isFinite(totalCost) || totalCost > MAX_MONEY) {
    errors.push("Chi phí tổng vượt quá giới hạn lưu trữ.");
  }
  if (!EXPENSE_TYPES.includes(data.expenseType))
    errors.push("Thể loại không hợp lệ.");
  if (
    !Number.isFinite(data.payableAmount) ||
    data.payableAmount < 0 ||
    data.payableAmount > MAX_MONEY
  ) {
    errors.push("Công nợ phải trả phải là số không âm và không vượt quá giới hạn.");
  } else if (
    Math.abs(data.payableAmount * 100 - Math.round(data.payableAmount * 100)) >
    0.0001
  ) {
    errors.push("Công nợ phải trả tối đa 2 chữ số thập phân.");
  }
  if (typeof data.isPayable !== "boolean")
    errors.push("Công nợ phải trả phải là giá trị boolean.");
  if (
    !Number.isSafeInteger(data.payableDays) ||
    data.payableDays < 0 ||
    data.payableDays > MAX_DAYS
  )
    errors.push("Số ngày phải trả phải là số nguyên không âm.");
  if (data.purchaseDate && !isValidDate(data.purchaseDate))
    errors.push("Ngày nhập hàng không hợp lệ.");
  if (data.paymentDate && !isValidDate(data.paymentDate))
    errors.push("Ngày trả tiền không hợp lệ.");
  if (!PAYMENT_METHODS.includes(data.paymentMethod))
    errors.push("Hình thức thanh toán không hợp lệ.");
  if (!STATUSES.includes(data.status)) errors.push("Tình trạng không hợp lệ.");
  if (data.expenseName && String(data.expenseName).trim().length > 200)
    errors.push("Tên chi phí tối đa 200 ký tự.");
  if (data.sourceName != null && typeof data.sourceName !== "string")
    errors.push("Nguồn hàng không hợp lệ.");
  if (data.sourceName && data.sourceName.length > 200)
    errors.push("Nguồn hàng tối đa 200 ký tự.");
  return errors;
};

const normalizeExpense = (data, paidAmount) => {
  const hasPaidAmount = paidAmount !== undefined;
  const totalCost = hasPaidAmount
    ? Math.round(paidAmount * 100) / 100
    : Math.round(data.unitCost * data.quantity * 100) / 100;

  return {
    ecosystem: data.ecosystem,
    expenseName: String(data.expenseName || "").trim(),
    category: data.category,
    sourceName: data.sourceName ? String(data.sourceName).trim() : null,
    unitCost: hasPaidAmount
      ? data.quantity > 0
        ? Math.round((totalCost / data.quantity) * 100) / 100
        : 0
      : data.unitCost,
    quantity: data.quantity,
    totalCost,
    expenseType: data.expenseType,
    payableAmount: data.payableAmount,
    isPayable: data.isPayable,
    payableDays: data.payableDays,
    purchaseDate: data.purchaseDate || null,
    paymentDate: data.paymentDate || null,
    paymentMethod: data.paymentMethod,
    status: data.status,
  };
};

const getPayablePayments = (expenseId, transaction) =>
  db.Debt.findAll({
    where: { expenseId, type: "tra" },
    attributes: ["amount"],
    raw: true,
    ...(transaction ? { transaction } : {}),
  });

const calculateCostFromPayments = (quantity, payments) => {
  const paidCents = payments.reduce((total, payment) => {
    const amount = Number(payment.amount);
    return total + (Number.isFinite(amount) ? Math.round(amount * 100) : 0);
  }, 0);
  const totalCost = paidCents / 100;

  return {
    totalCost,
    unitCost:
      quantity > 0 ? Math.round((totalCost / quantity) * 100) / 100 : 0,
  };
};

export const syncExpenseCostFromPayablePayments = async (
  expense,
  transaction,
) => {
  const payments = await getPayablePayments(expense.id, transaction);
  await expense.update(
    calculateCostFromPayments(Number(expense.quantity), payments),
    { transaction },
  );
};

const getExpenseWithCalculatedCost = (expense) => {
  const data = expense.toJSON();
  const payments = Array.isArray(data.payablePayments)
    ? data.payablePayments
    : [];
  const hasPayableDebt =
    data.isPayable || Number(data.payableAmount) > 0 || payments.length > 0;

  if (!hasPayableDebt) return data;

  return {
    ...data,
    ...calculateCostFromPayments(Number(data.quantity), payments),
  };
};

export const getExpenses = async () => {
  const expenses = await db.Expense.findAll({
    include: [
      {
        model: db.Debt,
        as: "payablePayments",
        attributes: ["id", "type", "date", "amount"],
        where: { type: "tra" },
        required: false,
      },
    ],
    order: [["createdAt", "DESC"]],
  });
  return {
    EM: "Lấy danh sách chi phí thành công.",
    EC: 0,
    DT: expenses.map(getExpenseWithCalculatedCost),
  };
};

export const createExpense = async (data) => {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { EM: "Dữ liệu chi phí không hợp lệ.", EC: 1, DT: null };
  }
  const normalizedData = {
    ...data,
    unitCost: parseNumber(data.unitCost),
    quantity: parseNumber(data.quantity),
    payableAmount:
      data.payableAmount === undefined ||
      data.payableAmount === null ||
      data.payableAmount === ""
        ? 0
        : parseNumber(data.payableAmount),
    payableDays:
      data.payableDays === undefined ||
      data.payableDays === null ||
      data.payableDays === ""
        ? 0
        : parseNumber(data.payableDays),
    isPayable: data.isPayable === undefined ? false : data.isPayable,
  };
  const errors = validateExpense(normalizedData);
  if (errors.length) return { EM: errors.join(" "), EC: 1, DT: null };

  const hasPayableDebt =
    normalizedData.isPayable || normalizedData.payableAmount > 0;
  const expense = await db.Expense.create(
    normalizeExpense(normalizedData, hasPayableDebt ? 0 : undefined),
  );
  return { EM: "Tạo khoản chi thành công.", EC: 0, DT: expense };
};

export const updateExpense = async (id, data) => {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { EM: "Dữ liệu chi phí không hợp lệ.", EC: 1, DT: null };
  }
  const normalizedData = {
    ...data,
    unitCost: parseNumber(data.unitCost),
    quantity: parseNumber(data.quantity),
    payableAmount:
      data.payableAmount === undefined ||
      data.payableAmount === null ||
      data.payableAmount === ""
        ? 0
        : parseNumber(data.payableAmount),
    payableDays:
      data.payableDays === undefined ||
      data.payableDays === null ||
      data.payableDays === ""
        ? 0
        : parseNumber(data.payableDays),
  };
  const expense = await db.Expense.findByPk(id);
  if (!expense) return { EM: "Không tìm thấy khoản chi.", EC: 2, DT: null };

  const payments = await getPayablePayments(expense.id);
  const errors = validateExpense(normalizedData, payments.length > 0);
  if (errors.length) return { EM: errors.join(" "), EC: 1, DT: null };

  const hasPayableDebt =
    normalizedData.isPayable ||
    normalizedData.payableAmount > 0 ||
    payments.length > 0;
  const paidAmount = payments.reduce((total, payment) => {
    const amount = Number(payment.amount);
    return total + (Number.isFinite(amount) ? amount : 0);
  }, 0);
  await expense.update(
    normalizeExpense(
      normalizedData,
      hasPayableDebt ? paidAmount : undefined,
    ),
  );
  return { EM: "Cập nhật khoản chi thành công.", EC: 0, DT: expense };
};

export const deleteExpense = async (id) => {
  const expense = await db.Expense.findByPk(id);
  if (!expense) return { EM: "Không tìm thấy khoản chi.", EC: 2, DT: null };
  await expense.destroy();
  return { EM: "Xóa khoản chi thành công.", EC: 0, DT: null };
};

export default { getExpenses, createExpense, updateExpense, deleteExpense };
