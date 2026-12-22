import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { toast } from "sonner";
import axiosInstance from "../../config/ApiClient";
import { formatDate, parseLocalDate, toBSInputValue } from "../../lib/nepali-date";
import { useCalendarPreference } from "../../lib/hooks/useCalendarPreference";

interface ISalaryItem {
  _id: string;
  payDate: string;
  basicPay: number;
  totalAllowances: number;
  totalDeductions: number;
  netPay: number;
  paymentMethod: string;
  status: string;
  notes?: string;
}

const fmtCurrency = (n: number) =>
  `रु ${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Read-only personal salary ledger for Employees and Managers. */
export default function MySalary() {
  const calPref = useCalendarPreference();
  const [records, setRecords] = useState<ISalaryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = (await axiosInstance.get("/company-settings/salaries/my")) as unknown as { data: ISalaryItem[] };
        if (active) setRecords(res.data || []);
      } catch {
        if (active) toast.error("Failed to load salary history");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const fmtPayDate = (iso: string) => {
    const dt = parseLocalDate(iso);
    if (isNaN(dt.getTime())) return "-";
    return calPref === "bs" ? `${toBSInputValue(dt)} (BS)` : formatDate(dt, "ad");
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Salary</h1>
        <p className="mt-1 text-slate-500">Your logged salary payments and breakdown</p>
      </div>

      <div className="bg-white rounded-2xl border border-border shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-500">Loading salary history...</div>
        ) : records.length === 0 ? (
          <div className="p-12 text-center">
            <Wallet size={28} className="mx-auto text-slate-300 mb-2" />
            <p className="text-sm text-slate-500">No salary records logged yet</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-100">
                  <th className="text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 py-3.5">Date</th>
                  <th className="text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 py-3.5">Basic Pay</th>
                  <th className="text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 py-3.5">Additions</th>
                  <th className="text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 py-3.5">Deductions</th>
                  <th className="text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 py-3.5">Net Pay</th>
                  <th className="text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-5 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r._id} className="border-b border-slate-50 hover:bg-secondary/20 transition-colors">
                    <td className="px-5 py-3.5 text-sm font-medium text-slate-800 whitespace-nowrap">{fmtPayDate(r.payDate)}</td>
                    <td className="px-5 py-3.5 text-right text-sm text-slate-700 whitespace-nowrap">{fmtCurrency(r.basicPay)}</td>
                    <td className="px-5 py-3.5 text-right text-sm text-emerald-600 whitespace-nowrap">
                      {r.totalAllowances > 0 ? `+${fmtCurrency(r.totalAllowances)}` : "—"}
                    </td>
                    <td className="px-5 py-3.5 text-right text-sm text-red-600 whitespace-nowrap">
                      {r.totalDeductions > 0 ? `-${fmtCurrency(r.totalDeductions)}` : "—"}
                    </td>
                    <td className="px-5 py-3.5 text-right text-sm font-bold text-slate-900 whitespace-nowrap">{fmtCurrency(r.netPay)}</td>
                    <td className="px-5 py-3.5 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                          r.status === "paid" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
