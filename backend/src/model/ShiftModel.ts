import mongoose from "mongoose";
import { tenantProxy } from "../config/tenantStore.js";

const ShiftSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    startTime: {
      type: String,
      required: true,
      trim: true,
    },
    endTime: {
      type: String,
      required: true,
      trim: true,
    },
    lateGracePeriodMinutes: {
      type: Number,
      default: 15,
      min: 0,
    },
    minimumWorkingMinutes: {
      type: Number,
      default: 240,
      min: 1,
    },
    halfDayMinimumMinutes: {
      type: Number,
      default: 150,
      min: 1,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    createdBy: {
      type: mongoose.Types.ObjectId,
      ref: "User",
      default: null,
    },
    updatedBy: {
      type: mongoose.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

const ShiftModel = mongoose.model("Shift", ShiftSchema);

export default tenantProxy("Shift", ShiftModel);
