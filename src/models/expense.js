"use strict";
const { Model } = require("sequelize");

module.exports = (sequelize, DataTypes) => {
  class Expense extends Model {
    static associate(models) {
      Expense.hasMany(models.Debt, {
        foreignKey: "expenseId",
        as: "payablePayments",
        onDelete: "CASCADE",
      });
    }
  }

  Expense.init(
    {
      ecosystem: { type: DataTypes.STRING, allowNull: false },
      expenseName: { type: DataTypes.STRING, allowNull: false },
      category: { type: DataTypes.STRING, allowNull: false },
      sourceName: { type: DataTypes.STRING, allowNull: true },
      unitCost: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
      quantity: { type: DataTypes.INTEGER, allowNull: false },
      totalCost: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
      expenseType: { type: DataTypes.STRING, allowNull: false },
      payableAmount: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      isPayable: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      payableDays: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      purchaseDate: { type: DataTypes.DATEONLY, allowNull: true },
      paymentDate: { type: DataTypes.DATEONLY, allowNull: true },
      paymentMethod: { type: DataTypes.STRING, allowNull: false },
      status: { type: DataTypes.STRING, allowNull: false },
    },
    {
      sequelize,
      modelName: "Expense",
      tableName: "Expense",
      freezeTableName: true,
    },
  );

  return Expense;
};
