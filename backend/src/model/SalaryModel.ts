import mongoose from "mongoose";
import { tenantProxy } from "../config/tenantStore.js";

const SalaryAdjustmentSchema = new mongoose.Schema(
  {
    label: {
      type: String,
      required: true,
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { _id: false },
);

const SalarySchema = new mongoose.Schema(
  {
    employee: {
      type: mongoose.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },
    payDate: {
      type: Date,
      required: true,
      index: true,
    },
    basicPay: {
      type: Number,
      required: true,
      min: 0,
    },
    allowances: {
      type: [SalaryAdjustmentSchema],
      default: [],
    },
    deductions: {
      type: [SalaryAdjustmentSchema],
      default: [],
    },
    totalAllowances: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalDeductions: {
      type: Number,
      default: 0,
      min: 0,
    },
    netPay: {
      type: Number,
      required: true,
      min: 0,
    },
    paymentMethod: {
      type: String,
      enum: ["bank_transfer", "cash", "cheque", "other"],
      default: "bank_transfer",
    },
    status: {
      type: String,
      enum: ["paid", "pending"],
      default: "paid",
    },
    notes: {
      type: String,
      default: "",
      trim: true,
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

const SalaryModel = mongoose.model("Salary", SalarySchema);

export default tenantProxy("Salary", SalaryModel);
