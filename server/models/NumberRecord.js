
import mongoose from "mongoose";

const numberRecordSchema = new mongoose.Schema(
  {
    number: {
      type: Number,
      required: true,
      min: 0,
      max: 999999
    },

    sessionId: {
      type: String,
      required: true,
      index: true
    },

    capturedAt: {
      type: Date,
      required: true,
      default: Date.now,
      index: true
    },

    source: {
      type: String,
      default: "screen-ocr"
    },

    confidence: {
      type: Number,
      min: 0,
      max: 100,
      default: null
    },

    verified: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

numberRecordSchema.index({
  sessionId: 1,
  capturedAt: -1
});

export default mongoose.model(
  "NumberRecord",
  numberRecordSchema
);
