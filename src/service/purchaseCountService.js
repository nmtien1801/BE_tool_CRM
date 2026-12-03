import db from "../models/index";

export const getCustomerPurchaseCounts = async (customerIds, transaction) => {
  const ids = [...new Set((customerIds || []).filter((id) => id !== null && id !== undefined))];
  if (ids.length === 0) return {};

  const histories = await db.PurchaseHistory.findAll({
    attributes: [
      "customerId",
      [db.Sequelize.fn("COUNT", db.Sequelize.col("id")), "purchaseCount"],
    ],
    where: {
      customerId: { [db.Sequelize.Op.in]: ids },
      date: { [db.Sequelize.Op.not]: null },
    },
    group: ["customerId"],
    raw: true,
    ...(transaction ? { transaction } : {}),
  });

  return histories.reduce((counts, history) => {
    counts[String(history.customerId)] = Number(history.purchaseCount) || 0;
    return counts;
  }, {});
};

export const refreshCustomerPurchaseCount = async (customerId, transaction) => {
  const counts = await getCustomerPurchaseCounts([customerId], transaction);
  const purchaseCount = counts[String(customerId)] || 0;

  await db.Customer.update(
    { purchaseCount },
    {
      where: { id: customerId },
      ...(transaction ? { transaction } : {}),
    },
  );

  return purchaseCount;
};
