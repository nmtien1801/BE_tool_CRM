"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable("PurchaseHistory");
    if (!columns.receivableDays) {
      await queryInterface.addColumn("PurchaseHistory", "receivableDays", {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0,
      });
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable("PurchaseHistory");
    if (columns.receivableDays) {
      await queryInterface.removeColumn("PurchaseHistory", "receivableDays");
    }
  },
};
