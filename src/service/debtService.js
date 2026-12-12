import db from "../models/index.js";
import { Op } from "sequelize";
import { syncExpenseCostFromPayablePayments } from "./expenseService.js";

const DEBT_TYPES = ["thu", "tra"];
const MAX_AMOUNT = 9999999999999.99;

const isValidDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
};

const parseAmount = (value) => {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number(value);
  return Number.NaN;
};

const toCents = (value) => Math.round(Number(value) * 100);
const fromCents = (value) => value / 100;
const errorResult = (message, code = 1) => ({
  EM: message,
  EC: code,
  DT: null,
});

const getDateFilter = (from, to) => {
  const hasFrom = Boolean(from);
  const hasTo = Boolean(to);

  if (
    (hasFrom && !isValidDate(from)) ||
    (hasTo && !isValidDate(to)) ||
    (hasFrom && hasTo && from > to)
  ) {
    return { error: "Khoảng ngày không hợp lệ." };
  }

  const dateFilter = {};
  if (hasFrom && hasTo) {
    dateFilter[Op.between] = [from, to];
  } else if (hasFrom) {
    dateFilter[Op.gte] = from;
  } else if (hasTo) {
    dateFilter[Op.lte] = to;
  }

  return {
    where: hasFrom || hasTo ? { date: dateFilter } : {},
  };
};

const validateReference = (data) => {
  const purchaseHistoryId =
    data.purchaseHistoryId == null ? "" : String(data.purchaseHistoryId).trim();
  const expenseId =
    data.expenseId == null || data.expenseId === ""
      ? null
      : Number(data.expenseId);

  if (
    data.type === "thu" &&
    purchaseHistoryId &&
    expenseId === null
  ) {
    return { purchaseHistoryId, expenseId: null };
  }

  if (
    data.type === "tra" &&
    !purchaseHistoryId &&
    Number.isSafeInteger(expenseId) &&
    expenseId > 0
  ) {
    return { purchaseHistoryId: null, expenseId };
  }

  return null;
};

const getBalanceSource = async (debt, transaction, lock = false) => {
  const isReceivable = debt.type === "thu";
  const model = isReceivable ? db.PurchaseHistory : db.Expense;
  const id = isReceivable ? debt.purchaseHistoryId : debt.expenseId;
  return model.findByPk(id, {
    transaction,
    ...(lock ? { lock: transaction.LOCK.UPDATE } : {}),
  });
};

const getRemainingCents = (source, type) =>
  toCents(type === "thu" ? source.receivableDebt : source.payableAmount);

const saveRemainingCents = (source, type, remainingCents, transaction) => {
  if (type === "thu") {
    return source.update(
      { receivableDebt: fromCents(remainingCents) },
      { transaction },
    );
  }

  return source.update(
    {
      payableAmount: fromCents(remainingCents),
      isPayable: remainingCents > 0,
    },
    { transaction },
  );
};

const rollbackAndReturn = async (transaction, result) => {
  await transaction.rollback();
  return result;
};

export const getDebts = async (filters = {}) => {
  const { type, purchaseHistoryId, expenseId, from, to } = filters;
  const dateCondition = getDateFilter(from, to);
  if (dateCondition.error) return errorResult(dateCondition.error);
  const where = { ...dateCondition.where };

  if (type) {
    if (!DEBT_TYPES.includes(type)) {
      return errorResult("Loại công nợ không hợp lệ.");
    }
    where.type = type;
  }

  if (purchaseHistoryId) {
    if (type && type !== "thu") {
      return errorResult("Giao dịch bán hàng chỉ áp dụng cho công nợ thu.");
    }
    where.purchaseHistoryId = String(purchaseHistoryId).trim();
  }

  if (expenseId !== undefined && expenseId !== "") {
    const parsedExpenseId = Number(expenseId);
    if (!Number.isSafeInteger(parsedExpenseId) || parsedExpenseId <= 0) {
      return errorResult("Mã khoản chi không hợp lệ.");
    }
    if (type && type !== "tra") {
      return errorResult("Khoản chi chỉ áp dụng cho công nợ trả.");
    }
    where.expenseId = parsedExpenseId;
  }

  const debts = await db.Debt.findAll({
    where,
    order: [
      ["date", "DESC"],
      ["id", "DESC"],
    ],
  });

  return { EM: "Lấy danh sách công nợ thành công.", EC: 0, DT: debts };
};

export const getDebtSummary = async ({ from, to } = {}) => {
  const dateCondition = getDateFilter(from, to);
  if (dateCondition.error) return errorResult(dateCondition.error);

  const debts = await db.Debt.findAll({
    where: dateCondition.where,
    attributes: ["type", "date", "amount"],
    include: [
      {
        model: db.PurchaseHistory,
        as: "purchaseHistory",
        attributes: ["date"],
        required: false,
      },
      {
        model: db.Expense,
        as: "expense",
        attributes: ["purchaseDate"],
        required: false,
      },
    ],
    raw: true,
    nest: true,
  });

  const summary = {
    totalDebtCollected: 0,
    totalDebtPaid: 0,
    averageCollectionDays: 0,
    averagePaymentDays: 0,
  };
  const days = {
    thu: { total: 0, count: 0 },
    tra: { total: 0, count: 0 },
  };

  for (const debt of debts) {
    const debtAmount = parseAmount(debt.amount);
    if (!Number.isFinite(debtAmount)) continue;
    if (debt.type === "thu") {
      summary.totalDebtCollected += debtAmount;
    } else if (debt.type === "tra") {
      summary.totalDebtPaid += debtAmount;
    } else {
      continue;
    }

    const startDate =
      debt.type === "thu"
        ? debt.purchaseHistory?.date
        : debt.expense?.purchaseDate;
    if (!startDate || !debt.date) continue;

    const elapsedDays =
      (Date.parse(`${debt.date}T00:00:00.000Z`) -
        Date.parse(`${startDate}T00:00:00.000Z`)) /
      86400000;
    if (!Number.isFinite(elapsedDays) || elapsedDays < 0) continue;

    days[debt.type].total += elapsedDays;
    days[debt.type].count += 1;
  }

  summary.averageCollectionDays = days.thu.count
    ? days.thu.total / days.thu.count
    : 0;
  summary.averagePaymentDays = days.tra.count
    ? days.tra.total / days.tra.count
    : 0;

  return { EM: "Tổng hợp công nợ thành công.", EC: 0, DT: summary };
};

export const createDebt = async (data) => {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return errorResult("Dữ liệu công nợ không hợp lệ.");
  }
  if (!DEBT_TYPES.includes(data.type)) {
    return errorResult("Loại công nợ phải là 'thu' hoặc 'tra'.");
  }
  if (!isValidDate(data.date)) {
    return errorResult("Ngày công nợ không hợp lệ.");
  }

  const amount = parseAmount(data.amount);
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > MAX_AMOUNT ||
    Math.abs(amount * 100 - Math.round(amount * 100)) > 0.0001
  ) {
    return errorResult("Số tiền phải lớn hơn 0 và tối đa 2 chữ số thập phân.");
  }

  const reference = validateReference(data);
  if (!reference) {
    return errorResult(
      "Công nợ thu cần purchaseHistoryId; công nợ trả cần expenseId.",
    );
  }

  const transaction = await db.sequelize.transaction();
  try {
    const debtData = { type: data.type, ...reference };
    const source = await getBalanceSource(debtData, transaction, true);
    if (!source) {
      return rollbackAndReturn(
        transaction,
        errorResult("Không tìm thấy giao dịch liên kết.", 2),
      );
    }

    const amountCents = toCents(amount);
    const remainingCents = getRemainingCents(source, data.type);
    if (amountCents > remainingCents) {
      return rollbackAndReturn(
        transaction,
        errorResult("Số tiền ghi nhận vượt quá công nợ còn lại."),
      );
    }

    const debt = await db.Debt.create(
      { ...debtData, date: data.date, amount: fromCents(amountCents) },
      { transaction },
    );
    await saveRemainingCents(
      source,
      data.type,
      remainingCents - amountCents,
      transaction,
    );
    if (data.type === "tra") {
      await syncExpenseCostFromPayablePayments(source, transaction);
    }
    await transaction.commit();

    return { EM: "Ghi nhận công nợ thành công.", EC: 0, DT: debt };
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
};

export const updateDebt = async (id, data) => {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return errorResult("Dữ liệu công nợ không hợp lệ.");
  }
  if (
    Object.prototype.hasOwnProperty.call(data, "type") ||
    Object.prototype.hasOwnProperty.call(data, "purchaseHistoryId") ||
    Object.prototype.hasOwnProperty.call(data, "expenseId")
  ) {
    return errorResult("Không thể đổi loại hoặc giao dịch liên kết của công nợ.");
  }

  const changes = {};
  if (Object.prototype.hasOwnProperty.call(data, "date")) {
    if (!isValidDate(data.date)) return errorResult("Ngày công nợ không hợp lệ.");
    changes.date = data.date;
  }
  if (Object.prototype.hasOwnProperty.call(data, "amount")) {
    const amount = parseAmount(data.amount);
    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > MAX_AMOUNT ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 0.0001
    ) {
      return errorResult("Số tiền phải lớn hơn 0 và tối đa 2 chữ số thập phân.");
    }
    changes.amount = fromCents(toCents(amount));
  }
  if (!Object.keys(changes).length) {
    return errorResult("Cần cung cấp ngày hoặc số tiền để cập nhật.");
  }

  const transaction = await db.sequelize.transaction();
  try {
    const debt = await db.Debt.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!debt) {
      return rollbackAndReturn(
        transaction,
        errorResult("Không tìm thấy công nợ.", 2),
      );
    }

    const source = await getBalanceSource(debt, transaction, true);
    if (!source) {
      return rollbackAndReturn(
        transaction,
        errorResult("Không tìm thấy giao dịch liên kết.", 2),
      );
    }

    const oldAmountCents = toCents(debt.amount);
    const newAmountCents = Object.prototype.hasOwnProperty.call(
      changes,
      "amount",
    )
      ? toCents(changes.amount)
      : oldAmountCents;
    const remainingCents = getRemainingCents(source, debt.type);
    const nextRemainingCents =
      remainingCents + oldAmountCents - newAmountCents;

    if (nextRemainingCents < 0) {
      return rollbackAndReturn(
        transaction,
        errorResult("Số tiền cập nhật vượt quá công nợ còn lại."),
      );
    }

    await debt.update(changes, { transaction });
    if (newAmountCents !== oldAmountCents) {
      await saveRemainingCents(
        source,
        debt.type,
        nextRemainingCents,
        transaction,
      );
    }
    if (debt.type === "tra") {
      await syncExpenseCostFromPayablePayments(source, transaction);
    }
    await transaction.commit();

    return { EM: "Cập nhật công nợ thành công.", EC: 0, DT: debt };
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
};

export const deleteDebt = async (id) => {
  const transaction = await db.sequelize.transaction();
  try {
    const debt = await db.Debt.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!debt) {
      return rollbackAndReturn(
        transaction,
        errorResult("Không tìm thấy công nợ.", 2),
      );
    }

    const source = await getBalanceSource(debt, transaction, true);
    if (!source) {
      return rollbackAndReturn(
        transaction,
        errorResult("Không tìm thấy giao dịch liên kết.", 2),
      );
    }

    const restoredCents =
      getRemainingCents(source, debt.type) + toCents(debt.amount);
    await saveRemainingCents(source, debt.type, restoredCents, transaction);
    await debt.destroy({ transaction });
    if (debt.type === "tra") {
      await syncExpenseCostFromPayablePayments(source, transaction);
    }
    await transaction.commit();

    return { EM: "Xóa công nợ thành công.", EC: 0, DT: null };
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    throw error;
  }
};

export default {
  getDebts,
  getDebtSummary,
  createDebt,
  updateDebt,
  deleteDebt,
};
