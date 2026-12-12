
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import connectDB from "./config/db.js";
import numberRoutes from "./routes/numberRoutes.js";

dotenv.config();

const app = express();

app.use(helmet());

app.use(cors({
  origin: process.env.CLIENT_URL,
  methods: ["GET", "POST", "PATCH", "DELETE"],
  allowedHeaders: ["Content-Type"]
}));

app.use(express.json({ limit: "20kb" }));

app.use(rateLimit({
  windowMs: 60 * 1000,
  limit: 120
}));

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Number Tracker API is running"
  });
});

app.use("/api/numbers", numberRoutes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found"
  });
});

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();

  app.listen(PORT, () => {
    console.log(
      `Number Tracker API running on port ${PORT}`
    );
  });
};

startServer();
