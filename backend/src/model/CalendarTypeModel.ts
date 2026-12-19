import mongoose from "mongoose";
import { tenantProxy } from "../config/tenantStore.js";

const CalendarTypeSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    category: {
      type: String,
      enum: ["event", "holiday", "both"],
      default: "both",
    },
    color: {
      type: String,
      required: true,
      trim: true,
      default: "#28469e",
    },
    createdBy: {
      type: mongoose.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

CalendarTypeSchema.index({ slug: 1, category: 1 }, { unique: true });

const CalendarTypeModel = mongoose.model("CalendarType", CalendarTypeSchema);

// tenant-aware export - company db auto-resolve huncha
export default tenantProxy("CalendarType", CalendarTypeModel);
