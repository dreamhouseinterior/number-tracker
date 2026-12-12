
import NumberRecord from "../models/NumberRecord.js";
import ExcelJS from "exceljs";

// Save a detected number
export const createNumber = async (req, res) => {
  try {
    const {
      number,
      sessionId,
      capturedAt,
      confidence
    } = req.body;

    if (
      number === undefined ||
      !Number.isSafeInteger(number) ||
      number < 0 ||
      number > 999999
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid number"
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
      number,
      sessionId,
      capturedAt: date,
      confidence:
        Number.isFinite(confidence) &&
        confidence >= 0 &&
        confidence <= 100
          ? confidence
          : null
    });

    res.status(201).json({
      success: true,
      message: "Number saved successfully",
      data: record
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// Get number history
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

    res.json({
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
    res.status(500).json({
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

    res.json({
      success: true,
      data: {
        total,
        frequencies,
        latest
      }
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// Correct a previously captured number
export const updateNumber = async (req, res) => {
  try {
    const { number } = req.body;

    if (
      !Number.isSafeInteger(number) ||
      number < 0 ||
      number > 999999
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid number"
      });
    }

    const record = await NumberRecord.findByIdAndUpdate(
      req.params.id,
      { number, verified: true },
      { new: true, runValidators: true }
    );

    if (!record) {
      return res.status(404).json({
        success: false,
        message: "Record not found"
      });
    }

    res.json({
      success: true,
      data: record
    });

  } catch (error) {
    res.status(500).json({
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

    res.json({
      success: true,
      message: "Record deleted"
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// Export to Excel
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
    const sheet = workbook.addWorksheet("Number History");

    sheet.columns = [
      { header: "Serial No", key: "serial", width: 12 },
      { header: "Number", key: "number", width: 15 },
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

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );

    res.setHeader(
      "Content-Disposition",
      'attachment; filename="number-history.xlsx"'
    );

    await workbook.xlsx.write(res);
    res.end();

  } catch (error) {
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        message: error.message
      });
    }
  }
};
