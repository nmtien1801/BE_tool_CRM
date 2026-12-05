import express from "express";
import debtController from "../controller/debtController.js";
import { checkUserJwt } from "../middleware/jwtAction.js";

const router = express.Router();

const debtApi = (app) => {
  router.use(checkUserJwt);
  router.get("/debts", debtController.getDebts);
  router.post("/debts", debtController.createDebt);
  router.put("/debts/:id", debtController.updateDebt);
  router.delete("/debts/:id", debtController.deleteDebt);
  return app.use("/api", router);
};

export default debtApi;
