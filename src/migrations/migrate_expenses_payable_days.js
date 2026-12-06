"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable("Expense");
    if (!columns.payableDays) {
      await queryInterface.addColumn("Expense", "payableDays", {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
      });
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable("Expense");
    if (columns.payableDays) {
      await queryInterface.removeColumn("Expense", "payableDays");
    }
  },
};
