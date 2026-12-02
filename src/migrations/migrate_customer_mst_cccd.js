"use strict";

module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable("Customer");
    if (!columns.MstCccd) {
      await queryInterface.addColumn("Customer", "MstCccd", {
        type: Sequelize.STRING,
      });
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable("Customer");
    if (columns.MstCccd) {
      await queryInterface.removeColumn("Customer", "MstCccd");
    }
  },
};
