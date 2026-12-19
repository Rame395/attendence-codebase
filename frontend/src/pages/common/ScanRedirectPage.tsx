import { Navigate, useSearchParams, Link } from "react-router-dom";
import { QrCode } from "lucide-react";
import { useAppSelector } from "../../lib/hooks/redux";

/**
 * Landing route for native camera QR scans: `/scan?qr=<branchToken>`.
 * Redirects unauthenticated users to `/login?redirect=...`, and routes logged-in
 * employees/managers to their dashboard with `?qr=` attached.
 */
export default function ScanRedirectPage() {
  const [searchParams] = useSearchParams();
  const qrToken = (searchParams.get("qr") || "").trim();
  const { isAuthenticated, authUser, isLoading } = useAppSelector((state) => state.auth);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface text-slate-500 text-sm gap-2">
        <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        Preparing QR attendance...
      </div>
    );
  }

  if (!qrToken) {
    if (!isAuthenticated) return <Navigate to="/login" replace />;
    const fallback = authUser?.role === "employee" ? "/employee" : authUser?.role === "platform_admin" ? "/PlatformAdmin" : "/admin";
    return <Navigate to={fallback} replace />;
  }

  if (!isAuthenticated) {
    const redirectTarget = encodeURIComponent(`/scan?qr=${encodeURIComponent(qrToken)}`);
    return <Navigate to={`/login?redirect=${redirectTarget}`} replace />;
  }

  if (authUser?.role === "employee") {
    return <Navigate to={`/employee?qr=${encodeURIComponent(qrToken)}`} replace />;
  }

  if (authUser?.role === "manager") {
    return <Navigate to={`/admin?qr=${encodeURIComponent(qrToken)}`} replace />;
  }

  const homePath = authUser?.role === "platform_admin" ? "/PlatformAdmin" : "/admin";

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface p-4">
      <div className="max-w-sm w-full bg-white rounded-2xl border border-border shadow-sm p-6 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
          <QrCode size={22} />
        </div>
        <h1 className="text-base font-bold text-slate-900">QR Attendance</h1>
        <p className="text-xs text-slate-500 leading-relaxed">
          Branch QR scan attendance is enabled for Employee and Manager accounts.
        </p>
        <Link
          to={homePath}
          className="inline-flex items-center justify-center w-full px-4 py-2.5 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary-hover transition-colors"
        >
          Go to Dashboard
        </Link>
      </div>
    </div>
  );
}
