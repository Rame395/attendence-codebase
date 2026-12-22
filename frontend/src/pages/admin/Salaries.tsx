import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Search, Download, Edit3, Trash2, X, Wallet } from "lucide-react";
import { toast } from "sonner";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import axiosInstance from "../../config/ApiClient";
import { formatDate, parseLocalDate, toBSInputValue, toLocalDateInput } from "../../lib/nepali-date";
import { useCalendarPreference } from "../../lib/hooks/useCalendarPreference";
import { useModalAccessibility } from "../../lib/hooks/useModalAccessibility";
import { getErrorMessage } from "../../lib/getErrorMessage";
import BSCalendarInput from "../../components/ui/BSCalendarInput";
import Pagination from "../../components/common/Pagination";
import ConfirmDialog from "../../components/ui/ConfirmDialog";

interface IAdjustment {
  label: string;
  amount: number;
}

interface ISalaryRecord {
  _id: string;
  employee?: {
    _id: string;
    name: string;
    employeeId: string;
    designation?: { name?: string } | null;
    department?: { name?: string } | null;
    branch?: { name?: string } | null;
  } | null;
  staffRole?: string;
  payDate: string;
  basicPay: number;
  allowances: IAdjustment[];
  deductions: IAdjustment[];
  totalAllowances: number;
  totalDeductions: number;
  netPay: number;
  paymentMethod: "bank_transfer" | "cash" | "cheque" | "other";
  status: "paid" | "pending";
  notes?: string;
}

interface IStaffOption {
  _id: string;
  name: string;
  employeeId: string;
  designation?: { name?: string } | null;
}

const fmtCurrency = (n: number) =>
  `रु ${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatLedgerDate = (iso: string, mode: "bs" | "ad") => {
  const dt = parseLocalDate(iso);
  if (isNaN(dt.getTime())) return "-";
  if (mode === "bs") {
    const bs = toBSInputValue(dt);
    return bs ? `${bs} (BS)` : formatDate(dt, "bs");
  }
  return formatDate(dt, "ad");
};

/** Staff Salary Ledger — payroll entries with dynamic additions & deductions (no TDS). */
export default function Salaries() {
  const calPref = useCalendarPreference();
  const [records, setRecords] = useState<ISalaryRecord[]>([]);
  const [staffList, setStaffList] = useState<IStaffOption[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [search, setSearch] = useState("");

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editItem, setEditItem] = useState<ISalaryRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const modalRef = useModalAccessibility<HTMLDivElement>(() => setShowModal(false), showModal);

  const [employee, setEmployee] = useState("");
  const [payDate, setPayDate] = useState(() => toLocalDateInput(new Date()));
  const [basicPay, setBasicPay] = useState("");
  const [allowances, setAllowances] = useState<IAdjustment[]>([]);
  const [deductions, setDeductions] = useState<IAdjustment[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<"bank_transfer" | "cash" | "cheque" | "other">("bank_transfer");
  const [status, setStatus] = useState<"paid" | "pending">("paid");
  const [notes, setNotes] = useState("");

  // Delete dialog
  const [deleteTarget, setDeleteTarget] = useState<ISalaryRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchSalaries = useCallback(async () => {
    try {
      setLoading(true);
      const params: Record<string, string> = {};
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;
      if (search.trim()) params.q = search.trim();
      const res = (await axiosInstance.get("/company-settings/salaries", { params })) as unknown as { data: ISalaryRecord[] };
      setRecords(res.data || []);
      setPage(1);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to load salary ledger"));
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, search]);

  useEffect(() => {
    void fetchSalaries();
  }, [fetchSalaries]);

  useEffect(() => {
    (async () => {
      try {
        const res = (await axiosInstance.get("/employees", { params: { includeStaff: "true" } })) as unknown as {
          data: IStaffOption[];
        };
        setStaffList(res.data || []);
      } catch {
        // silent
      }
    })();
  }, []);

  const totalPages = Math.max(1, Math.ceil(records.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRecords = records.slice((safePage - 1) * pageSize, safePage * pageSize);

  const summary = useMemo(() => {
    return records.reduce(
      (acc, r) => {
        acc.basic += Number(r.basicPay || 0);
        acc.allowances += Number(r.totalAllowances || 0);
        acc.deductions += Number(r.totalDeductions || 0);
        acc.net += Number(r.netPay || 0);
        return acc;
      },
      { basic: 0, allowances: 0, deductions: 0, net: 0 },
    );
  }, [records]);

  const liveNetPay = useMemo(() => {
    const b = Number(basicPay) || 0;
    const add = allowances.reduce((s, a) => s + (Number(a.amount) || 0), 0);
    const ded = deductions.reduce((s, d) => s + (Number(d.amount) || 0), 0);
    return Math.max(0, b + add - ded);
  }, [basicPay, allowances, deductions]);

  const openCreate = () => {
    setEditItem(null);
    setEmployee("");
    setPayDate(toLocalDateInput(new Date()));
    setBasicPay("");
    setAllowances([]);
    setDeductions([]);
    setPaymentMethod("bank_transfer");
    setStatus("paid");
    setNotes("");
    setShowModal(true);
  };

  const openEdit = (rec: ISalaryRecord) => {
    setEditItem(rec);
    setEmployee(rec.employee?._id || "");
    setPayDate(toLocalDateInput(parseLocalDate(rec.payDate)));
    setBasicPay(String(rec.basicPay ?? ""));
    setAllowances((rec.allowances || []).map((a) => ({ ...a })));
    setDeductions((rec.deductions || []).map((d) => ({ ...d })));
    setPaymentMethod(rec.paymentMethod || "bank_transfer");
    setStatus(rec.status || "paid");
    setNotes(rec.notes || "");
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employee) {
      toast.error("Please select a staff member");
      return;
    }
    if (!payDate) {
      toast.error("Please select a pay date");
      return;
    }
    const basicNum = Number(basicPay);
    if (!basicPay || Number.isNaN(basicNum) || basicNum < 0) {
      toast.error("Please enter a valid basic pay");
      return;
    }

    const cleanAllowances = allowances.filter((a) => a.label.trim() && Number(a.amount) >= 0);
    const cleanDeductions = deductions.filter((d) => d.label.trim() && Number(d.amount) >= 0);

    const payload = {
      employee,
      payDate,
      basicPay: basicNum,
      allowances: cleanAllowances.map((a) => ({ label: a.label.trim(), amount: Number(a.amount) || 0 })),
      deductions: cleanDeductions.map((d) => ({ label: d.label.trim(), amount: Number(d.amount) || 0 })),
      paymentMethod,
      status,
      notes: notes.trim(),
    };

    try {
      setSaving(true);
      if (editItem) {
        await axiosInstance.put(`/company-settings/salaries/${editItem._id}`, payload);
        toast.success("Salary record updated");
      } else {
        await axiosInstance.post("/company-settings/salaries", payload);
        toast.success("Salary logged successfully");
      }
      setShowModal(false);
      await fetchSalaries();
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to save salary record"));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      setIsDeleting(true);
      await axiosInstance.delete(`/company-settings/salaries/${deleteTarget._id}`);
      toast.success("Salary record deleted");
      setDeleteTarget(null);
      await fetchSalaries();
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to delete salary record"));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportPDF = () => {
    if (records.length === 0) {
      toast.error("No salary records to export");
      return;
    }
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(16);
    doc.text("Staff Salary Ledger", 14, 16);
    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(
      `Date Range: ${startDate || "All"} to ${endDate || "All"}   |   Total Net Pay: NPR ${summary.net.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`,
      14,
      23,
    );

    autoTable(doc, {
      startY: 28,
      head: [["Date", "Staff Name", "Designation", "Basic Pay", "Additions", "Deductions", "Net Pay", "Status"]],
      body: records.map((r) => [
        formatLedgerDate(r.payDate, calPref),
        r.employee?.name || "-",
        r.employee?.designation?.name || r.staffRole || "Staff",
        `NPR ${Number(r.basicPay || 0).toFixed(2)}`,
        `NPR ${Number(r.totalAllowances || 0).toFixed(2)}`,
        `NPR ${Number(r.totalDeductions || 0).toFixed(2)}`,
        `NPR ${Number(r.netPay || 0).toFixed(2)}`,
        r.status.toUpperCase(),
      ]),
      styles: { fontSize: 8 },
    });

    doc.save(`salary_ledger_${toLocalDateInput(new Date())}.pdf`);
    toast.success("Salary ledger exported");
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Staff Salary Ledger</h1>
          <p className="mt-1 text-slate-500">Dedicated ledger for payroll and dynamic additions &amp; deductions</p>
        </div>
        <button
          onClick={openCreate}
          className="flex items-center gap-2 px-5 py-2.5 bg-primary text-white rounded-xl font-medium text-sm shadow-lg shadow-primary/20 hover:bg-primary-hover transition-all"
        >
          <Plus size={16} /> Log Salary
        </button>
      </div>

      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-border p-4">
          <p className="text-xs text-slate-500">Total Entries</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{records.length}</p>
        </div>
        <div className="bg-white rounded-2xl border border-border p-4">
          <p className="text-xs text-slate-500">Total Basic Pay</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{fmtCurrency(summary.basic)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-border p-4">
          <p className="text-xs text-slate-500">Total Deductions</p>
          <p className="text-xl font-bold text-red-600 mt-1">-{fmtCurrency(summary.deductions)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-border p-4">
          <p className="text-xs text-slate-500">Total Net Pay</p>
          <p className="text-xl font-bold text-primary mt-1">{fmtCurrency(summary.net)}</p>
        </div>
      </div>

      {/* Filter & Table Card */}
      <div className="bg-white rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-44">
              <BSCalendarInput
                label="From Date"
                value={startDate ? parseLocalDate(startDate) : null}
                onChange={(d) => setStartDate(d ? toLocalDateInput(d) : "")}
                placeholder="Start date"
              />
            </div>
            <div className="w-44">
              <BSCalendarInput
                label="To Date"
                value={endDate ? parseLocalDate(endDate) : null}
                onChange={(d) => setEndDate(d ? toLocalDateInput(d) : "")}
                placeholder="End date"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                aria-label="Search staff name"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search staff name..."
                className="pl-9 pr-4 py-2.5 rounded-xl border border-border text-sm outline-none focus:border-primary w-56"
              />
            </div>
            <button
              type="button"
              onClick={handleExportPDF}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border text-sm font-medium text-slate-700 hover:bg-secondary/30 transition-colors"
            >
              <Download size={15} /> Export
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-slate-500">Loading salary ledger...</div>
        ) : records.length === 0 ? (
          <div className="p-12 text-center">
            <Wallet size={28} className="mx-auto text-slate-300 mb-2" />
            <p className="text-sm text-slate-500">No salary entries found</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-100">
                  <th className="text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 py-3.5">Date</th>
                  <th className="text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 py-3.5">Staff Name</th>
                  <th className="text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 py-3.5">Basic Pay</th>
                  <th className="text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 py-3.5">Additions / Deductions</th>
                  <th className="text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 py-3.5">Net Pay</th>
                  <th className="text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 py-3.5">Status</th>
                  <th className="text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 pr-6 py-3.5">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagedRecords.map((r) => (
                  <tr key={r._id} className="border-b border-slate-50 hover:bg-secondary/20 transition-colors">
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <p className="text-sm font-medium text-slate-800">{formatLedgerDate(r.payDate, calPref)}</p>
                      {calPref === "bs" && (
                        <p className="text-[11px] text-slate-400">{formatLedgerDate(r.payDate, "ad")}</p>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="text-sm font-semibold text-slate-900">{r.employee?.name || "Unknown"}</p>
                      <p className="text-[11px] uppercase tracking-wider text-slate-400">
                        {r.employee?.designation?.name || (r.staffRole === "manager" ? "MANAGER" : "STAFF")}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-right text-sm text-slate-700 whitespace-nowrap font-medium">
                      {fmtCurrency(r.basicPay)}
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs whitespace-nowrap space-y-0.5">
                      {r.totalAllowances > 0 && (
                        <p className="text-emerald-600 font-medium">+{fmtCurrency(r.totalAllowances)}</p>
                      )}
                      {r.totalDeductions > 0 && (
                        <p className="text-red-600 font-medium">-{fmtCurrency(r.totalDeductions)}</p>
                      )}
                      {r.totalAllowances === 0 && r.totalDeductions === 0 && (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right text-sm font-bold text-slate-900 whitespace-nowrap">
                      {fmtCurrency(r.netPay)}
                    </td>
                    <td className="px-5 py-3.5 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                          r.status === "paid" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-5 pr-6 py-3.5 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(r)}
                          aria-label={`Edit salary for ${r.employee?.name || "staff"}`}
                          className="p-2 rounded-xl text-amber-500 hover:bg-amber-50 transition-colors"
                          title="Edit"
                        >
                          <Edit3 size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(r)}
                          aria-label={`Delete salary for ${r.employee?.name || "staff"}`}
                          className="p-2 rounded-xl text-red-500 hover:bg-red-50 transition-colors"
                          title="Delete"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && records.length > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={records.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemName="entries"
          />
        )}
      </div>

      {/* Log / Edit Salary Modal */}
      {showModal && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 overflow-y-auto"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowModal(false);
          }}
        >
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="salary-modal-title"
            tabIndex={-1}
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg my-8 outline-none"
          >
            <div className="flex items-center justify-between p-6 border-b border-slate-100">
              <h3 id="salary-modal-title" className="font-bold text-lg text-slate-900">
                {editItem ? "Edit Salary Entry" : "Log Salary"}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="Close modal"
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-400"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSave} noValidate className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              <div>
                <label htmlFor="salary-staff" className="block text-sm font-medium text-slate-700 mb-1">
                  Staff Member *
                </label>
                <select
                  id="salary-staff"
                  value={employee}
                  onChange={(e) => setEmployee(e.target.value)}
                  disabled={!!editItem}
                  className="w-full border border-border rounded-xl px-4 py-2.5 text-sm bg-white outline-none focus:border-primary disabled:bg-slate-50"
                >
                  <option value="">Select staff member</option>
                  {staffList.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name} ({s.employeeId}) {s.designation?.name ? `— ${s.designation.name}` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <BSCalendarInput
                  label="Pay Date *"
                  value={payDate ? parseLocalDate(payDate) : null}
                  onChange={(d) => setPayDate(d ? toLocalDateInput(d) : "")}
                  placeholder="Select date"
                />
                <div>
                  <label htmlFor="salary-basic" className="block text-sm font-medium text-slate-700 mb-1">
                    Basic Pay (रु) *
                  </label>
                  <input
                    id="salary-basic"
                    type="number"
                    min="0"
                    step="0.01"
                    value={basicPay}
                    onChange={(e) => setBasicPay(e.target.value)}
                    placeholder="e.g. 25000"
                    className="w-full border border-border rounded-xl px-4 py-2.5 text-sm outline-none focus:border-primary"
                  />
                </div>
              </div>

              {/* Dynamic Additions / Allowances */}
              <div className="rounded-xl border border-border p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Additions / Allowances (Optional)</span>
                  <button
                    type="button"
                    onClick={() => setAllowances((prev) => [...prev, { label: "", amount: 0 }])}
                    className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                  >
                    <Plus size={12} /> Add Addition
                  </button>
                </div>
                {allowances.map((item, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={item.label}
                      onChange={(e) =>
                        setAllowances((prev) => prev.map((a, i) => (i === idx ? { ...a, label: e.target.value } : a)))
                      }
                      placeholder="e.g. Bonus, Travel"
                      className="flex-1 border border-border rounded-lg px-3 py-1.5 text-xs outline-none focus:border-primary"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.amount}
                      onChange={(e) =>
                        setAllowances((prev) =>
                          prev.map((a, i) => (i === idx ? { ...a, amount: Number(e.target.value) } : a)),
                        )
                      }
                      className="w-28 border border-border rounded-lg px-3 py-1.5 text-xs outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={() => setAllowances((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove addition"
                      className="p-1.5 text-slate-400 hover:text-red-500"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>

              {/* Dynamic Deductions (no TDS) */}
              <div className="rounded-xl border border-border p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Deductions (Optional)</span>
                  <button
                    type="button"
                    onClick={() => setDeductions((prev) => [...prev, { label: "", amount: 0 }])}
                    className="text-xs font-semibold text-red-600 hover:underline flex items-center gap-1"
                  >
                    <Plus size={12} /> Add Deduction
                  </button>
                </div>
                {deductions.map((item, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={item.label}
                      onChange={(e) =>
                        setDeductions((prev) => prev.map((d, i) => (i === idx ? { ...d, label: e.target.value } : d)))
                      }
                      placeholder="e.g. Advance, Unpaid Leave"
                      className="flex-1 border border-border rounded-lg px-3 py-1.5 text-xs outline-none focus:border-primary"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.amount}
                      onChange={(e) =>
                        setDeductions((prev) =>
                          prev.map((d, i) => (i === idx ? { ...d, amount: Number(e.target.value) } : d)),
                        )
                      }
                      className="w-28 border border-border rounded-lg px-3 py-1.5 text-xs outline-none focus:border-primary"
                    />
                    <button
                      type="button"
                      onClick={() => setDeductions((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove deduction"
                      className="p-1.5 text-slate-400 hover:text-red-500"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="salary-method" className="block text-sm font-medium text-slate-700 mb-1">
                    Payment Method
                  </label>
                  <select
                    id="salary-method"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as any)}
                    className="w-full border border-border rounded-xl px-3.5 py-2.5 text-sm bg-white outline-none focus:border-primary"
                  >
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cash">Cash</option>
                    <option value="cheque">Cheque</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="salary-status" className="block text-sm font-medium text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    id="salary-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as any)}
                    className="w-full border border-border rounded-xl px-3.5 py-2.5 text-sm bg-white outline-none focus:border-primary"
                  >
                    <option value="paid">Paid</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="salary-notes" className="block text-sm font-medium text-slate-700 mb-1">
                  Notes (optional)
                </label>
                <textarea
                  id="salary-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full border border-border rounded-xl px-4 py-2 text-sm outline-none focus:border-primary resize-none"
                />
              </div>

              {/* Net Pay summary */}
              <div className="rounded-xl bg-secondary/40 border border-primary/20 px-4 py-3 flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-700">Calculated Net Pay</span>
                <span className="text-lg font-bold text-primary">{fmtCurrency(liveNetPay)}</span>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="flex-1 px-4 py-2.5 rounded-xl border border-border text-sm text-slate-600 hover:bg-secondary/30"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 px-5 py-2.5 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-50"
                >
                  {saving ? "Saving..." : editItem ? "Update" : "Save Salary"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => !isDeleting && setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        variant="danger"
        title="Delete salary record?"
        description="This payroll entry will be permanently removed from the ledger."
        itemName={deleteTarget ? `${deleteTarget.employee?.name || "Staff"} — ${fmtCurrency(deleteTarget.netPay)}` : undefined}
        confirmLabel="Delete entry"
        isLoading={isDeleting}
      />
    </div>
  );
}
