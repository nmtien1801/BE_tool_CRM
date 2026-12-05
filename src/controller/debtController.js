import debtService from "../service/debtService.js";

const sendServiceResponse = (res, result) => {
  const status = result.EC === 0 ? 200 : result.EC === 2 ? 404 : 400;
  return res.status(status).json(result);
};

export const getDebts = async (req, res) => {
  try {
    return sendServiceResponse(res, await debtService.getDebts(req.query));
  } catch (error) {
    console.error("Error getting debts:", error);
    return res.status(500).json({
      EM: "Không thể lấy danh sách công nợ.",
      EC: -1,
      DT: null,
    });
  }
};

export const createDebt = async (req, res) => {
  try {
    return sendServiceResponse(res, await debtService.createDebt(req.body));
  } catch (error) {
    console.error("Error creating debt:", error);
    return res.status(500).json({
      EM: "Không thể ghi nhận công nợ.",
      EC: -1,
      DT: null,
    });
  }
};

export const updateDebt = async (req, res) => {
  try {
    return sendServiceResponse(
      res,
      await debtService.updateDebt(req.params.id, req.body),
    );
  } catch (error) {
    console.error("Error updating debt:", error);
    return res.status(500).json({
      EM: "Không thể cập nhật công nợ.",
      EC: -1,
      DT: null,
    });
  }
};

export const deleteDebt = async (req, res) => {
  try {
    return sendServiceResponse(res, await debtService.deleteDebt(req.params.id));
  } catch (error) {
    console.error("Error deleting debt:", error);
    return res.status(500).json({
      EM: "Không thể xóa công nợ.",
      EC: -1,
      DT: null,
    });
  }
};

export default { getDebts, createDebt, updateDebt, deleteDebt };
