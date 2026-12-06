const db = require("../models");
const { Customer, PurchaseHistory, sequelize } = db;
const MAX_DAYS = 2147483647;

const normalizeBoolean = (value, defaultValue = false) => {
  if (value === undefined || value === null) return defaultValue;
  if (typeof value === "string") {
    return ["true", "1", "yes", "on"].includes(value.toLowerCase());
  }
  return Boolean(value);
};

const normalizeDays = (value, defaultValue = 0) => {
  if (value === undefined || value === null || value === "") return defaultValue;
  const days = Number(value);
  return Number.isSafeInteger(days) && days >= 0 && days <= MAX_DAYS
    ? days
    : null;
};

const normalizeDate = (date) => {
  if (!date) return null;
  const value = String(date).trim();
  const dmyMatch = value.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  return value;
};

const generatePurchaseHistoryId = (customerId) => {
  return `PH-${customerId}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
};

// READ Single Purchase History
const getPurchaseHistoryById = async (historyId) => {
  return PurchaseHistory.findByPk(historyId, {
    include: [{ model: Customer, as: "customer" }],
  });
};

// READ All Purchase Histories By Customer
const getPurchaseHistoriesByCustomer = async (customerId) => {
  const customer = await Customer.findByPk(customerId, {
    include: [{ model: PurchaseHistory, as: "purchaseHistories" }],
  });
  return customer ? customer.purchaseHistories : [];
};

// CREATE Purchase History
const createPurchaseHistory = async (customerId, data) => {
  const receivableDays = normalizeDays(data.receivableDays);
  if (receivableDays === null) {
    return {
      EM: "Số ngày phải thu phải là số nguyên không âm",
      EC: 1,
      DT: "",
    };
  }

  const transaction = await sequelize.transaction();
  try {
    const customer = await Customer.findByPk(customerId, { transaction });
    if (!customer) {
      await transaction.rollback();
      return {
        EM: "Customer not found",
        EC: 1,
        DT: "",
      };
    }

    const historyData = {
      ...data,
      id: generatePurchaseHistoryId(customerId),
      customerId,
      date: normalizeDate(data.date),
      products: data.products || "",
      invoiceLink: data.invoiceLink || "",
      category: data.category || "",
      itemType: data.itemType || "",
      quote: data.quote || "",
      price:
        data.price !== undefined && data.price !== null
          ? Number(data.price) || 0
          : 0,
      receivableDays,
      rentalDays:
        data.rentalDays !== undefined && data.rentalDays !== null
          ? Number(data.rentalDays) || 0
          : 0,
      paymentMethod: data.paymentMethod || "",
      customerSource: data.customerSource || "",
      referralCustomerId:
        data.referralCustomerId !== undefined && data.referralCustomerId !== ""
          ? Number(data.referralCustomerId) || null
          : null,
      seller: data.seller || "",
      ads: normalizeBoolean(data.ads),
      issue: data.issue || "",
      consultant: data.consultant || "",
      careStaff: data.careStaff || "",
      careMethods: Array.isArray(data.careMethods) ? data.careMethods : [],
      promotions: Array.isArray(data.promotions) ? data.promotions : [],
    };

    const createdHistory = await PurchaseHistory.create(historyData, {
      transaction,
    });

    const purchaseCount = await PurchaseHistory.count({
      where: {
        customerId,
        date: { [db.Sequelize.Op.not]: null },
      },
      transaction,
    });

    await customer.update({ purchaseCount }, { transaction });

    await transaction.commit();

    return {
      EM: "Create purchase history successfully",
      EC: 0,
      DT: await getPurchaseHistoryById(createdHistory.id),
    };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

// UPDATE Purchase History
const updatePurchaseHistory = async (historyId, data) => {
  const receivableDays =
    data.receivableDays === undefined
      ? undefined
      : normalizeDays(data.receivableDays);
  if (receivableDays === null) {
    return {
      EM: "Số ngày phải thu phải là số nguyên không âm",
      EC: 1,
      DT: "",
    };
  }

  const transaction = await sequelize.transaction();
  try {
    const history = await PurchaseHistory.findByPk(historyId, { transaction });
    if (!history) {
      await transaction.rollback();
      return {
        EM: "Purchase history not found",
        EC: 1,
        DT: "",
      };
    }

    const updatedData = {
      ...data,
      date: data.date === undefined ? history.date : normalizeDate(data.date),
      products: data.products ?? history.products,
      invoiceLink: data.invoiceLink ?? history.invoiceLink,
      category: data.category ?? history.category,
      itemType: data.itemType ?? history.itemType,
      quote: data.quote ?? history.quote,
      price:
        data.price !== undefined && data.price !== null
          ? Number(data.price) || 0
          : history.price,
      receivableDays: receivableDays ?? history.receivableDays ?? 0,
      rentalDays:
        data.rentalDays !== undefined && data.rentalDays !== null
          ? Number(data.rentalDays) || 0
          : history.rentalDays,
      paymentMethod: data.paymentMethod ?? history.paymentMethod,
      customerSource: data.customerSource ?? history.customerSource,
      referralCustomerId:
        data.referralCustomerId === undefined
          ? history.referralCustomerId
          : data.referralCustomerId === "" || data.referralCustomerId === null
            ? null
            : Number(data.referralCustomerId) || null,
      seller: data.seller ?? history.seller,
      ads:
        data.ads !== undefined
          ? normalizeBoolean(data.ads)
          : history.ads,
      issue: data.issue ?? history.issue,
      consultant: data.consultant ?? history.consultant,
      careStaff: data.careStaff ?? history.careStaff,
      careMethods: Array.isArray(data.careMethods)
        ? data.careMethods
        : history.careMethods,
      promotions: Array.isArray(data.promotions)
        ? data.promotions
        : history.promotions,
    };

    await history.update(updatedData, { transaction });
    const purchaseCount = await PurchaseHistory.count({
      where: {
        customerId: history.customerId,
        date: { [db.Sequelize.Op.not]: null },
      },
      transaction,
    });
    await Customer.update(
      { purchaseCount },
      { where: { id: history.customerId }, transaction },
    );
    await transaction.commit();

    return {
      EM: "Update purchase history successfully",
      EC: 0,
      DT: await getPurchaseHistoryById(history.id),
    };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

// DELETE Purchase History
const deletePurchaseHistory = async (historyId) => {
  const transaction = await sequelize.transaction();
  try {
    const history = await PurchaseHistory.findByPk(historyId, { transaction });
    if (!history) {
      await transaction.rollback();
      return {
        EM: "Purchase history not found",
        EC: 1,
        DT: "",
      };
    }

    const customerId = history.customerId;
    await history.destroy({ transaction });

    const purchaseCount = await PurchaseHistory.count({
      where: {
        customerId,
        date: { [db.Sequelize.Op.not]: null },
      },
      transaction,
    });

    await Customer.update(
      { purchaseCount },
      { where: { id: customerId }, transaction },
    );

    await transaction.commit();

    return {
      EM: "Delete purchase history successfully",
      EC: 0,
      DT: { customerId, purchaseCount },
    };
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

// Xuất bản dưới dạng CommonJS cho controller hiện tại sử dụng require()
module.exports = {
  getPurchaseHistoryById,
  getPurchaseHistoriesByCustomer,
  createPurchaseHistory,
  updatePurchaseHistory,
  deletePurchaseHistory,
};
