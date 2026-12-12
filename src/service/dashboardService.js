import db from "../models/index.js";
import { Op } from "sequelize";
import { ECOSYSTEMS, COST_CATEGORIES, LABELS } from "./CRM.js";
import { getDebtSummary } from "./debtService.js";

const BUSINESS_ECOSYSTEMS = [...ECOSYSTEMS, "CHUNG"];

const MANAGEMENT_COST_CATEGORIES = [
  "Kế toán",
  "Văn phòng",
  "Tài nguyên",
  "Khác",
];

const isValidDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
};

const amount = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const promotionAmount = (promotions) =>
  (Array.isArray(promotions) ? promotions : []).reduce(
    (total, promotion) => total + amount(promotion?.event),
    0,
  );

const emptyEcosystemTotals = () => ({
  revenue: 0,
  totalDiscount: 0,
  totalCost: 0,
  grossCost: 0,
  grossProfit: 0,
  grossMargin: 0,
  operatingCost: 0,
  unclassifiedCost: 0,
  totalReceivableDebt: 0,
  totalPayableDebt: 0,
});

export const getBusinessDashboard = async ({ from, to } = {}) => {
  // 1. Kiểm tra khoảng ngày (giống getMarketingDashboard)
  const hasFrom = Boolean(from);
  const hasTo = Boolean(to);

  if (
    (hasFrom && !isValidDate(from)) ||
    (hasTo && !isValidDate(to)) ||
    (hasFrom && hasTo && from > to)
  ) {
    return {
      EM: "Khoảng ngày không hợp lệ.",
      EC: 1,
      DT: null,
    };
  }

  // 2. Xây dựng điều kiện lọc ngày
  const dateFilter = {};

  if (hasFrom && hasTo) {
    dateFilter[Op.between] = [from, to];
  } else if (hasFrom) {
    dateFilter[Op.gte] = from;
  } else if (hasTo) {
    dateFilter[Op.lte] = to;
  }

  // 3. Lấy doanh thu và chi phí
  const [revenueRows, expenseRows, payableDebtRows, debtSummary] =
    await Promise.all([
      db.PurchaseHistory.findAll({
        where: {
          date: {
            [Op.not]: null,
            ...dateFilter,
          },
        },
        attributes: ["price", "promotions", "receivableDebt"],
        include: [
          {
            model: db.Customer,
            as: "customer",
            attributes: ["ecosystem"],
            required: true,
            where: {
              ecosystem: { [Op.in]: ECOSYSTEMS },
            },
          },
        ],
        raw: true,
        nest: true,
      }),

      db.Expense.findAll({
        where: {
          paymentDate: {
            [Op.not]: null,
            ...dateFilter,
          },
        },
        attributes: ["ecosystem", "category", "totalCost"],
        raw: true,
      }),

      db.Expense.findAll({
        where: {
          purchaseDate: {
            [Op.not]: null,
            ...dateFilter,
          },
        },
        attributes: ["ecosystem", "payableAmount"],
        raw: true,
      }),

      getDebtSummary({ from, to }),
    ]);

  if (debtSummary.EC !== 0) return debtSummary;

  // 4. Khởi tạo dữ liệu theo hệ sinh thái
  const byEcosystem = Object.fromEntries(
    BUSINESS_ECOSYSTEMS.map((ecosystem) => [
      ecosystem,
      {
        ...emptyEcosystemTotals(),
        categories: Object.fromEntries(
          COST_CATEGORIES.map((category) => [category, 0]),
        ),
      },
    ]),
  );

  // 5. Tính doanh thu
  for (const row of revenueRows) {
    const ecosystem = row.customer?.ecosystem;

    if (byEcosystem[ecosystem]) {
      byEcosystem[ecosystem].revenue += amount(row.price);
      byEcosystem[ecosystem].totalDiscount += promotionAmount(row.promotions);
      byEcosystem[ecosystem].totalReceivableDebt += amount(row.receivableDebt);
    }
  }

  // 6. Tính chi phí
  for (const row of expenseRows) {
    const metrics = byEcosystem[row.ecosystem];

    if (
      !metrics ||
      !Object.prototype.hasOwnProperty.call(metrics.categories, row.category)
    ) {
      continue;
    }

    const cost = amount(row.totalCost);

    metrics.categories[row.category] += cost;
    metrics.totalCost += cost;
  }

  // 6.1 Tính công nợ còn phải trả theo khoản chi
  for (const row of payableDebtRows) {
    const metrics = byEcosystem[row.ecosystem];
    if (metrics) {
      metrics.totalPayableDebt += amount(row.payableAmount);
    }
  }

  // 7. Tính các chỉ số từng hệ sinh thái
  for (const [ecosystem, metrics] of Object.entries(byEcosystem)) {
    metrics.grossCost =
      ecosystem === "CMIC_STUDIO"
        ? metrics.categories["Sản phẩm"]
        : ecosystem === "CMIC_MEDIA"
          ? metrics.categories["Nhân sự"] + metrics.categories["Sản phẩm"]
          : 0;

    metrics.operatingCost =
      metrics.categories["Nhân sự"] +
      metrics.categories.Marketing +
      metrics.categories["Vận chuyển"] +
      metrics.categories["Hoàn tiền"];

    metrics.unclassifiedCost = metrics.categories["Đầu tư"];

    metrics.grossProfit = metrics.revenue - metrics.grossCost;

    metrics.grossMargin = metrics.revenue
      ? (metrics.grossProfit / metrics.revenue) * 100
      : 0;
  }

  // 8. Tổng hợp toàn bộ hệ sinh thái
  const categories = Object.fromEntries(
    COST_CATEGORIES.map((category) => [
      category,
      {
        total: 0,
        CMIC_STUDIO: 0,
        CMIC_MEDIA: 0,
        CHUNG: 0,
      },
    ]),
  );

  const overall = {
    ...(debtSummary.DT || {}),
    revenue: 0,
    totalDiscount: 0,
    totalCost: 0,
    managementCost: 0,
    profitBeforeTax: 0,
    totalReceivableDebt: 0,
    totalPayableDebt: 0,
  };

  for (const ecosystem of BUSINESS_ECOSYSTEMS) {
    const metrics = byEcosystem[ecosystem];

    overall.revenue += metrics.revenue;
    overall.totalDiscount += metrics.totalDiscount;
    overall.totalCost += metrics.totalCost;
    overall.totalReceivableDebt += metrics.totalReceivableDebt;
    overall.totalPayableDebt += metrics.totalPayableDebt;

    for (const category of COST_CATEGORIES) {
      categories[category][ecosystem] = metrics.categories[category];
      categories[category].total += metrics.categories[category];
    }
  }

  // Tính managementCost chung toàn bộ hệ sinh thái (gồm CMIC_STUDIO, CMIC_MEDIA, CHUNG)
  overall.managementCost = BUSINESS_ECOSYSTEMS.reduce((sum, ecosystem) => {
    const ecoCategories = byEcosystem[ecosystem]?.categories || {};
    return (
      sum +
      MANAGEMENT_COST_CATEGORIES.reduce(
        (ecoSum, category) => ecoSum + amount(ecoCategories[category]),
        0,
      )
    );
  }, 0);

  overall.profitBeforeTax = overall.revenue - overall.totalCost;

  // 9. Trả kết quả
  return {
    EM: "Lấy báo cáo kinh doanh thành công.",
    EC: 0,
    DT: {
      from: from || "",
      to: to || "",
      overall,
      ecosystems: byEcosystem,
      categories: COST_CATEGORIES.map((category) => ({
        category,
        ...categories[category],
      })),
    },
  };
};

const normalizePhone = (phone) => String(phone || "").replace(/\D/g, "");
const customerKey = (customer) => {
  const phone = normalizePhone(customer.phone);
  return `${customer.ecosystem}:${phone || `customer-${customer.id}`}`;
};

const allowedEcosystemsFor = (user) => {
  if (String(user.role).toLowerCase() === "admin") return ECOSYSTEMS;
  return [
    ...(user.cmicStudio ? ["CMIC_STUDIO"] : []),
    ...(user.cmicMedia ? ["CMIC_MEDIA"] : []),
  ];
};

const groupSumsByCustomer = (rows, valueKey) =>
  rows.reduce((result, row) => {
    const customerId = String(row.customerId);
    result[customerId] = {
      sum: amount(row[valueKey]),
      count: amount(row.purchaseCount),
    };
    return result;
  }, {});

export const getMarketingDashboard = async (
  { from, to, ecosystem, label, ads },
  user,
) => {
  // 1. Kiểm tra khoảng ngày
  const hasFrom = Boolean(from);
  const hasTo = Boolean(to);

  if (
    (hasFrom && !isValidDate(from)) ||
    (hasTo && !isValidDate(to)) ||
    (hasFrom && hasTo && from > to)
  ) {
    return { EM: "Khoảng ngày không hợp lệ.", EC: 1, DT: null };
  }

  const labels = [
    ...new Set(
      (Array.isArray(label) ? label : String(label || "").split(","))
        .map((value) => String(value).trim())
        .filter(Boolean),
    ),
  ];

  if (labels.some((value) => !LABELS.includes(value))) {
    return {
      EM: "Trạng thái khách hàng không hợp lệ.",
      EC: 1,
      DT: null,
    };
  }

  const onlyAds =
    ads === true ||
    String(ads || "")
      .trim()
      .toLowerCase() === "true";

  const hasEcosystemFilter =
    ecosystem !== undefined && ecosystem !== null && ecosystem !== "";

  if (
    hasEcosystemFilter &&
    (typeof ecosystem !== "string" || !ECOSYSTEMS.includes(ecosystem))
  ) {
    return {
      EM: "Hệ sinh thái không hợp lệ.",
      EC: 1,
      DT: null,
    };
  }

  const allowedEcosystems = allowedEcosystemsFor(user);

  if (!allowedEcosystems.length) {
    return {
      EM: "Bạn chưa được phân công hệ sinh thái.",
      EC: 0,
      DT: {
        from: from || "",
        to: to || "",
        label: labels.join(","),
        ads: onlyAds,
        customerCount: 0,
        periodValue: 0,
        lifetimeValue: 0,
        customers: [],
      },
    };
  }

  if (hasEcosystemFilter && !allowedEcosystems.includes(ecosystem)) {
    return {
      EM: "Bạn không có quyền truy cập hệ sinh thái này.",
      EC: 1,
      DT: null,
    };
  }

  const ecosystems = hasEcosystemFilter ? [ecosystem] : allowedEcosystems;

  // 2. Lấy danh sách khách hàng
  const customers = await db.Customer.findAll({
    where: {
      ecosystem: { [Op.in]: ecosystems },
      ...(labels.length ? { label: { [Op.in]: labels } } : {}),
    },
    attributes: ["id", "fullName", "phone", "email", "ecosystem", "label"],
    order: [["updatedAt", "DESC"]],
    raw: true,
  });

  // 3. Gộp khách hàng trùng thông tin
  const groupedCustomers = new Map();

  for (const customer of customers) {
    const key = customerKey(customer);

    if (!groupedCustomers.has(key)) {
      groupedCustomers.set(key, {
        ...customer,
        customerIds: [],
      });
    }

    groupedCustomers.get(key).customerIds.push(customer.id);
  }

  const customerIds = customers.map((customer) => customer.id);

  const adsFilter = onlyAds ? { ads: true } : {};

  // 4. Xây dựng điều kiện lọc ngày
  const dateFilter = {};

  if (hasFrom && hasTo) {
    dateFilter[Op.between] = [from, to];
  } else if (hasFrom) {
    dateFilter[Op.gte] = from;
  } else if (hasTo) {
    dateFilter[Op.lte] = to;
  }

  let periodSums = {};
  let lifetimeSums = {};

  // 5. Thống kê giao dịch
  if (customerIds.length) {
    const [periodRows, lifetimeRows] = await Promise.all([
      // Giao dịch trong khoảng thời gian được chọn
      // Nếu không chọn ngày thì lấy tất cả giao dịch có date
      db.PurchaseHistory.findAll({
        where: {
          customerId: { [Op.in]: customerIds },

          // Chỉ sử dụng date, không sử dụng exchangeDate
          date: {
            [Op.not]: null,
            ...dateFilter,
          },

          ...adsFilter,
        },
        attributes: [
          "customerId",
          [db.Sequelize.fn("SUM", db.Sequelize.col("price")), "periodValue"],
          [db.Sequelize.fn("COUNT", db.Sequelize.col("id")), "purchaseCount"],
        ],
        group: ["customerId"],
        raw: true,
      }),

      // Tổng giao dịch từ trước đến nay
      db.PurchaseHistory.findAll({
        where: {
          customerId: { [Op.in]: customerIds },
          date: {
            [Op.not]: null,
          },
        },
        attributes: [
          "customerId",
          [db.Sequelize.fn("SUM", db.Sequelize.col("price")), "lifetimeValue"],
          [
            db.Sequelize.fn("COUNT", db.Sequelize.col("id")),
            "lifetimePurchaseCount",
          ],
        ],
        group: ["customerId"],
        raw: true,
      }),
    ]);

    // 6. Gom dữ liệu theo khách hàng
    periodSums = groupSumsByCustomer(periodRows, "periodValue");

    lifetimeSums = groupSumsByCustomer(lifetimeRows, "lifetimeValue");

    // Gán số lần mua trong kỳ
    for (const row of periodRows) {
      const key = String(row.customerId);

      if (!periodSums[key]) {
        periodSums[key] = {
          sum: 0,
          count: 0,
        };
      }

      periodSums[key].count = amount(row.purchaseCount);
    }

    // Gán tổng số lần mua
    for (const row of lifetimeRows) {
      const key = String(row.customerId);

      if (!lifetimeSums[key]) {
        lifetimeSums[key] = {
          sum: 0,
          count: 0,
        };
      }

      lifetimeSums[key].count = amount(row.lifetimePurchaseCount);
    }
  }

  // 7. Tạo báo cáo từng khách hàng
  const customerReports = [];

  for (const customer of groupedCustomers.values()) {
    const periodValue = customer.customerIds.reduce(
      (total, id) => total + (periodSums[String(id)]?.sum || 0),
      0,
    );

    const lifetimeValue = customer.customerIds.reduce(
      (total, id) => total + (lifetimeSums[String(id)]?.sum || 0),
      0,
    );

    const purchaseCount = customer.customerIds.reduce(
      (total, id) => total + (periodSums[String(id)]?.count || 0),
      0,
    );

    const lifetimePurchaseCount = customer.customerIds.reduce(
      (total, id) => total + (lifetimeSums[String(id)]?.count || 0),
      0,
    );

    // Khi bật lọc Ads, bỏ qua khách hàng không có giao dịch Ads
    if (onlyAds && purchaseCount === 0) {
      continue;
    }

    customerReports.push({
      id: customer.id,
      fullName: customer.fullName,
      phone: customer.phone,
      email: customer.email,
      ecosystem: customer.ecosystem,
      label: customer.label,

      periodValue,
      lifetimeValue,

      purchaseCount,
      lifetimePurchaseCount,
    });
  }

  // 8. Tính tổng doanh thu
  const totals = customerReports.reduce(
    (result, customer) => ({
      periodValue: result.periodValue + customer.periodValue,

      lifetimeValue: result.lifetimeValue + customer.lifetimeValue,
    }),
    {
      periodValue: 0,
      lifetimeValue: 0,
    },
  );

  // 9. Trả kết quả
  return {
    EM: "Lấy báo cáo marketing thành công.",
    EC: 0,
    DT: {
      from: from || "",
      to: to || "",
      label: labels.join(","),
      ads: onlyAds,

      customerCount: customerReports.length,

      ...totals,

      customers: customerReports,
    },
  };
};

export default { getBusinessDashboard, getMarketingDashboard };
