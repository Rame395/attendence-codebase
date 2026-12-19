import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download, Printer, RefreshCw, X, QrCode, MapPin } from "lucide-react";
import { toast } from "sonner";
import axiosInstance from "../../config/ApiClient";
import { useAppSelector } from "../../lib/hooks/redux";
import { useModalAccessibility } from "../../lib/hooks/useModalAccessibility";
import { getErrorMessage } from "../../lib/getErrorMessage";

interface IBranchQrData {
  _id: string;
  name: string;
  code: string;
  address?: string;
  qrToken: string;
}

interface BranchQrModalProps {
  branchId: string | null;
  branchName?: string;
  onClose: () => void;
}

/** Modal for viewing, downloading, printing, and regenerating a branch's attendance QR poster. */
export default function BranchQrModal({ branchId, branchName, onClose }: BranchQrModalProps) {
  const { authUser } = useAppSelector((state) => state.auth);
  const { settings } = useAppSelector((state) => state.companySetting);
  const modalRef = useModalAccessibility<HTMLDivElement>(onClose, !!branchId);

  const [loading, setLoading] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [qrData, setQrData] = useState<IBranchQrData | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");

  const companyName = settings.companyName || "Attendance System";
  const isSuperAdmin = authUser?.role === "super_admin";

  const buildQrImage = useCallback(async (token: string) => {
    const scanUrl = `${window.location.origin}/scan?qr=${encodeURIComponent(token)}`;
    const url = await QRCode.toDataURL(scanUrl, {
      width: 360,
      margin: 2,
      color: { dark: "#0f172a", light: "#ffffff" },
    });
    setQrDataUrl(url);
  }, []);

  useEffect(() => {
    if (!branchId) {
      setQrData(null);
      setQrDataUrl("");
      setConfirmRegen(false);
      return;
    }

    let active = true;
    (async () => {
      try {
        setLoading(true);
        const res = (await axiosInstance.get(`/branches/${branchId}/qr`)) as unknown as { data: IBranchQrData };
        if (!active) return;
        setQrData(res.data);
        await buildQrImage(res.data.qrToken);
      } catch (err) {
        if (active) toast.error(getErrorMessage(err, "Failed to load branch QR code"));
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [branchId, buildQrImage]);

  const handleRegenerate = async () => {
    if (!branchId) return;
    try {
      setRegenerating(true);
      const res = (await axiosInstance.post(`/branches/${branchId}/qr/regenerate`)) as unknown as {
        data: IBranchQrData;
      };
      setQrData(res.data);
      await buildQrImage(res.data.qrToken);
      setConfirmRegen(false);
      toast.success("Branch QR code regenerated. Previous printouts are now invalid.");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to regenerate QR code"));
    } finally {
      setRegenerating(false);
    }
  };

  const handleDownloadPoster = () => {
    if (!qrDataUrl || !qrData) return;
    const canvas = document.createElement("canvas");
    const width = 640;
    const height = 820;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);

    // Top brand header bar
    ctx.fillStyle = "#28469e";
    ctx.fillRect(0, 0, width, 130);

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText(companyName, width / 2, 58);

    ctx.font = "600 18px sans-serif";
    ctx.fillStyle = "#cae8e8";
    ctx.fillText("BRANCH ATTENDANCE CHECK-IN / CHECK-OUT", width / 2, 95);

    // Branch name & code
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 26px sans-serif";
    ctx.fillText(`${qrData.name} (${qrData.code})`, width / 2, 185);

    if (qrData.address) {
      ctx.fillStyle = "#64748b";
      ctx.font = "16px sans-serif";
      ctx.fillText(qrData.address.slice(0, 60), width / 2, 218);
    }

    const img = new Image();
    img.onload = () => {
      const qrSize = 360;
      const qrX = (width - qrSize) / 2;
      const qrY = 250;

      ctx.strokeStyle = "#d9e8e8";
      ctx.lineWidth = 3;
      ctx.strokeRect(qrX - 16, qrY - 16, qrSize + 32, qrSize + 32);
      ctx.drawImage(img, qrX, qrY, qrSize, qrSize);

      ctx.fillStyle = "#1e293b";
      ctx.font = "bold 18px sans-serif";
      ctx.fillText("Scan with Phone Camera or Attendance App", width / 2, 675);

      ctx.fillStyle = "#64748b";
      ctx.font = "15px sans-serif";
      ctx.fillText("Location (GPS) verification is required within office premises.", width / 2, 708);

      const link = document.createElement("a");
      link.download = `${qrData.code || "branch"}-attendance-qr.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    };
    img.src = qrDataUrl;
  };

  const handlePrintPoster = () => {
    if (!qrDataUrl || !qrData) return;
    const printWin = window.open("", "_blank", "width=700,height=900");
    if (!printWin) {
      toast.error("Please allow pop-ups to print the QR poster");
      return;
    }
    const safeCompany = companyName.replace(/</g, "&lt;");
    const safeBranch = `${qrData.name} (${qrData.code})`.replace(/</g, "&lt;");
    const safeAddress = (qrData.address || "").replace(/</g, "&lt;");

    printWin.document.write(`<!doctype html>
<html>
  <head>
    <title>${safeBranch} - Attendance QR</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 32px; display: flex; justify-content: center; background: #fff; color: #0f172a; }
      .poster { width: 100%; max-width: 480px; border: 2px solid #d9e8e8; border-radius: 20px; overflow: hidden; text-align: center; }
      .header { background: #28469e; color: #fff; padding: 24px 20px; }
      .header h1 { margin: 0; font-size: 22px; }
      .header p { margin: 6px 0 0; font-size: 12px; letter-spacing: 1px; color: #cae8e8; font-weight: 600; }
      .body { padding: 28px 24px; }
      .branch { font-size: 20px; font-weight: 700; margin: 0 0 4px; }
      .address { font-size: 13px; color: #64748b; margin: 0 0 20px; }
      .qr-box { display: inline-block; padding: 14px; border: 2px solid #d9e8e8; border-radius: 16px; background: #fff; }
      .qr-box img { display: block; width: 260px; height: 260px; }
      .hint { margin: 20px 0 4px; font-size: 15px; font-weight: 600; }
      .sub { margin: 0; font-size: 12px; color: #64748b; }
    </style>
  </head>
  <body>
    <div class="poster">
      <div class="header">
        <h1>${safeCompany}</h1>
        <p>ATTENDANCE CHECK-IN / CHECK-OUT</p>
      </div>
      <div class="body">
        <p class="branch">${safeBranch}</p>
        ${safeAddress ? `<p class="address">${safeAddress}</p>` : ""}
        <div class="qr-box"><img src="${qrDataUrl}" alt="Branch QR Code" /></div>
        <p class="hint">Scan with Phone Camera or Attendance App</p>
        <p class="sub">GPS location verification applies inside branch geofence.</p>
      </div>
    </div>
    <script>window.onload = function() { window.print(); };</script>
  </body>
</html>`);
    printWin.document.close();
  };

  if (!branchId) return null;

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 overflow-y-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="branch-qr-modal-title"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden outline-none my-8"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <QrCode size={18} />
            </div>
            <div>
              <h3 id="branch-qr-modal-title" className="font-bold text-base text-slate-900">
                Branch Attendance QR
              </h3>
              <p className="text-xs text-slate-500">{qrData?.name || branchName || "Loading..."}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-xl hover:bg-slate-100 text-slate-400"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {loading ? (
            <div className="py-16 flex flex-col items-center gap-3 text-slate-500 text-sm">
              <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              Generating branch QR...
            </div>
          ) : qrData && qrDataUrl ? (
            <>
              {/* Poster preview */}
              <div className="rounded-2xl border border-border overflow-hidden text-center bg-white shadow-sm">
                <div className="bg-primary text-white px-4 py-3">
                  <p className="text-sm font-bold truncate">{companyName}</p>
                  <p className="text-[10px] tracking-widest uppercase text-secondary font-semibold mt-0.5">
                    Attendance Check-In / Check-Out
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-sm font-bold text-slate-900">
                    {qrData.name} ({qrData.code})
                  </p>
                  {qrData.address && (
                    <p className="text-[11px] text-slate-500 mt-0.5 inline-flex items-center gap-1">
                      <MapPin size={10} /> {qrData.address}
                    </p>
                  )}
                  <div className="mt-4 inline-block p-3 rounded-2xl border border-border bg-white">
                    <img src={qrDataUrl} alt={`QR Code for ${qrData.name}`} className="w-48 h-48 block" />
                  </div>
                  <p className="text-xs font-semibold text-slate-700 mt-3">
                    Scan with phone camera or Attendance App
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Staff must be inside the branch GPS geofence
                  </p>
                </div>
              </div>

              {/* Actions */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleDownloadPoster}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-primary-hover transition-colors"
                >
                  <Download size={15} /> Download PNG
                </button>
                <button
                  type="button"
                  onClick={handlePrintPoster}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-border text-sm font-semibold text-slate-700 hover:bg-secondary/30 transition-colors"
                >
                  <Printer size={15} /> Print Poster
                </button>
              </div>

              {/* Regenerate (Super Admin only) */}
              {isSuperAdmin && (
                <div className="pt-2 border-t border-slate-100">
                  {!confirmRegen ? (
                    <button
                      type="button"
                      onClick={() => setConfirmRegen(true)}
                      className="w-full flex items-center justify-center gap-1.5 text-xs font-medium text-slate-500 hover:text-amber-700 py-1.5 transition-colors"
                    >
                      <RefreshCw size={12} /> Regenerate QR Code (invalidates old printouts)
                    </button>
                  ) : (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-2.5">
                      <p className="text-xs text-amber-900">
                        Regenerating will immediately invalidate all previously printed QR posters for{" "}
                        <strong>{qrData.name}</strong>. Continue?
                      </p>
                      <div className="flex gap-2 justify-end">
                        <button
                          type="button"
                          onClick={() => setConfirmRegen(false)}
                          disabled={regenerating}
                          className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-xs font-medium text-slate-700"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleRegenerate}
                          disabled={regenerating}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-50"
                        >
                          {regenerating ? "Regenerating..." : "Yes, Regenerate"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="py-10 text-center text-sm text-slate-500">Could not load branch QR code.</div>
          )}
        </div>
      </div>
    </div>
  );
}
