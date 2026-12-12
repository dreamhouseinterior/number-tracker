
import express from "express";

import {
  createNumber,
  getNumbers,
  getStatistics,
  updateNumber,
  deleteNumber,
  exportNumbers
} from "../controllers/numberController.js";

const router = express.Router();

router.post("/", createNumber);
router.get("/", getNumbers);
router.get("/statistics", getStatistics);
router.get("/export", exportNumbers);

router.patch("/:id", updateNumber);
router.delete("/:id", deleteNumber);

export default router;
