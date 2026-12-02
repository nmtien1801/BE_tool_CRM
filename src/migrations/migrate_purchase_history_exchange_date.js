"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable("PurchaseHistory");
    if (!columns.exchangeDate) {
      await queryInterface.addColumn("PurchaseHistory", "exchangeDate", {
        type: Sequelize.DATEONLY,
      });
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable("PurchaseHistory");
    if (columns.exchangeDate) {
      await queryInterface.removeColumn("PurchaseHistory", "exchangeDate");
    }
  },
};
