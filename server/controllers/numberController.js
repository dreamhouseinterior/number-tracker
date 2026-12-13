
import NumberRecord from "../models/NumberRecord.js";
import ExcelJS from "exceljs";

// Validate and normalize a multiplier
const parseMultiplier = (value) => {
  if (typeof value !== "string") {
    return null;
  }

  const rawValue = value.trim();

  // Accept values such as 3x, 3.25x, 73.85x
  const match = rawValue.match(
    /^(\d+(?:\.\d+)?)\s*x$/i
  );

  if (!match) {
    return null;
  }

  const number = Number(match[1]);

  if (
    !Number.isFinite(number) ||
    number < 0 ||
    number > 999999
  ) {
    return null;
  }

  return {
    rawValue: `${match[1]}x`,
    number
  };
};

// Save a detected multiplier
export const createNumber = async (req, res) => {
  try {
    const {
      rawValue,
      number,
      sessionId,
      capturedAt,
      confidence
    } = req.body;

    // Prefer original OCR text
    let parsed;

    if (rawValue !== undefined) {
      parsed = parseMultiplier(rawValue);
    } else if (
      typeof number === "number" &&
      Number.isFinite(number) &&
      number >= 0 &&
      number <= 999999
    ) {
      // Backward compatibility for older clients
      parsed = {
        number,
        rawValue: `${number}x`
      };
    }

    if (!parsed) {
      return res.status(400).json({
        success: false,
        message: "Invalid multiplier. Example: 3.25x"
      });
    }

    if (
      typeof sessionId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(sessionId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid session ID"
      });
    }

    const date = capturedAt
      ? new Date(capturedAt)
      : new Date();

    if (Number.isNaN(date.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Invalid capture timestamp"
      });
    }

    const record = await NumberRecord.create({
      number: parsed.number,
      rawValue: parsed.rawValue,
      sessionId,
      capturedAt: date,
      confidence:
        Number.isFinite(confidence) &&
        confidence >= 0 &&
        confidence <= 100
          ? confidence
          : null
    });

    return res.status(201).json({
      success: true,
      message: "Multiplier saved successfully",
      data: record
    });

  } catch (error) {
    console.error("Save multiplier error:", error);

    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// Get multiplier history
export const getNumbers = async (req, res) => {
  try {
    const page = Math.max(
      1,
      parseInt(req.query.page) || 1
    );

    const limit = Math.min(
      200,
      Math.max(1, parseInt(req.query.limit) || 50)
    );

    const filter = {};

    if (req.query.sessionId) {
      filter.sessionId = req.query.sessionId;
    }

    const [records, total] = await Promise.all([
      NumberRecord.find(filter)
        .sort({ capturedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      NumberRecord.countDocuments(filter)
    ]);

    return res.json({
      success: true,
      data: records,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// Get statistics
export const getStatistics = async (req, res) => {
  try {
    const match = {};

    if (req.query.sessionId) {
      match.sessionId = req.query.sessionId;
    }

    const [total, frequencies, latest] = await Promise.all([
      NumberRecord.countDocuments(match),

      NumberRecord.aggregate([
        { $match: match },
        {
          $group: {
            _id: "$number",
            count: { $sum: 1 }
          }
        },
        { $sort: { count: -1, _id: 1 } }
      ]),

      NumberRecord.findOne(match)
        .sort({ capturedAt: -1 })
        .lean()
    ]);

    return res.json({
      success: true,
      data: {
        total,
        frequencies,
        latest
      }
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// Correct a previously captured multiplier
export const updateNumber = async (req, res) => {
  try {
    const { rawValue, number } = req.body;

    let parsed;

    if (rawValue !== undefined) {
      parsed = parseMultiplier(rawValue);
    } else if (
      typeof number === "number" &&
      Number.isFinite(number) &&
      number >= 0 &&
      number <= 999999
    ) {
      parsed = {
        number,
        rawValue: `${number}x`
      };
    }

    if (!parsed) {
      return res.status(400).json({
        success: false,
        message: "Invalid multiplier"
      });
    }

    const record = await NumberRecord.findByIdAndUpdate(
      req.params.id,
      {
        number: parsed.number,
        rawValue: parsed.rawValue,
        verified: true
      },
      {
        new: true,
        runValidators: true
      }
    );

    if (!record) {
      return res.status(404).json({
        success: false,
        message: "Record not found"
      });
    }

    return res.json({
      success: true,
      data: record
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// Delete a record
export const deleteNumber = async (req, res) => {
  try {
    const record = await NumberRecord.findByIdAndDelete(
      req.params.id
    );

    if (!record) {
      return res.status(404).json({
        success: false,
        message: "Record not found"
      });
    }

    return res.json({
      success: true,
      message: "Record deleted"
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// Export multiplier history to Excel
export const exportNumbers = async (req, res) => {
  try {
    const filter = {};

    if (req.query.sessionId) {
      filter.sessionId = req.query.sessionId;
    }

    const records = await NumberRecord.find(filter)
      .sort({ capturedAt: 1 })
      .lean();

    const workbook = new ExcelJS.Workbook();

    const sheet = workbook.addWorksheet("Game History");

    sheet.columns = [
      { header: "Serial No", key: "serial", width: 12 },
      { header: "Original Multiplier", key: "rawValue", width: 22 },
      { header: "Numeric Value", key: "number", width: 16 },
      { header: "Date", key: "date", width: 16 },
      { header: "Time", key: "time", width: 16 },
      { header: "Session ID", key: "sessionId", width: 30 },
      { header: "OCR Confidence", key: "confidence", width: 18 },
      { header: "Verified", key: "verified", width: 12 }
    ];

    records.forEach((record, index) => {
      const date = new Date(record.capturedAt);

      sheet.addRow({
        serial: index + 1,
        rawValue: record.rawValue || `${record.number}x`,
        number: record.number,
        date: date.toLocaleDateString("en-GB", {
          timeZone: "Asia/Kolkata"
        }),
        time: date.toLocaleTimeString("en-GB", {
          timeZone: "Asia/Kolkata"
        }),
        sessionId: record.sessionId,
        confidence: record.confidence,
        verified: record.verified ? "Yes" : "No"
      });
    });

    sheet.getRow(1).font = {
      bold: true
    };

    sheet.views = [
      { state: "frozen", ySplit: 1 }
    ];

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );

    res.setHeader(
      "Content-Disposition",
      'attachment; filename="game-history.xlsx"'
    );

    await workbook.xlsx.write(res);
    res.end();

  } catch (error) {
    console.error("Excel export error:", error);

    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
};
