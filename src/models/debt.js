"use strict";
const { Model } = require("sequelize");

module.exports = (sequelize, DataTypes) => {
  class Debt extends Model {
    static associate(models) {
      Debt.belongsTo(models.PurchaseHistory, {
        foreignKey: "purchaseHistoryId",
        as: "purchaseHistory",
        onDelete: "CASCADE",
      });
      Debt.belongsTo(models.Expense, {
        foreignKey: "expenseId",
        as: "expense",
        onDelete: "CASCADE",
      });
    }
  }

  Debt.init(
    {
      type: {
        type: DataTypes.ENUM("thu", "tra"),
        allowNull: false,
      },
      date: { type: DataTypes.DATEONLY, allowNull: false },
      amount: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
      purchaseHistoryId: { type: DataTypes.STRING, allowNull: true },
      expenseId: { type: DataTypes.INTEGER, allowNull: true },
    },
    {
      sequelize,
      modelName: "Debt",
      tableName: "Debt",
      freezeTableName: true,
    },
  );

  return Debt;
};
