"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("Debt", {
      id: {
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
        type: Sequelize.INTEGER,
      },
      type: {
        type: Sequelize.ENUM("thu", "tra"),
        allowNull: false,
      },
      date: { type: Sequelize.DATEONLY, allowNull: false },
      amount: { type: Sequelize.DECIMAL(15, 2), allowNull: false },
      purchaseHistoryId: {
        type: Sequelize.STRING,
        allowNull: true,
        references: { model: "PurchaseHistory", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      expenseId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: "Expense", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      createdAt: {
        allowNull: false,
        type: Sequelize.DATE,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
      },
      updatedAt: {
        allowNull: false,
        type: Sequelize.DATE,
        defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
      },
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("Debt");
  },
};
