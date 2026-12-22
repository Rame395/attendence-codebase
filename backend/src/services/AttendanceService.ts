import mongoose from "mongoose";
import AttendanceModel from "../model/AttendanceModel.js";
import EmployeeModel from "../model/EmployeeModel.js";
import UserModel from "../model/UserModel.js";
import BranchModel from "../model/BranchModel.js";
import CompanySettingModel from "../model/CompanySettingModel.js";
import ShiftModel from "../model/ShiftModel.js";
import HolidayModel from "../model/HolidayModel.js";
import LeaveRequestModel from "../model/LeaveRequestModel.js";
import { distanceInMeters } from "../utils/geofence.js";
import NotificationService from "./NotificationService.js";
import { COMPANY_TIMEZONE, timeZoneOffsetMinutes, wallClockParts, tzInstant, tzDayRange, parseTimeOnDate } from "../utils/timezone.js";
import { countActualEmployees } from "../utils/employeeCount.js";

// GPS accuracy max limit (meter) - .env bata override garna milcha, default 300m (indoor/poor signal samet cover)
function getMaxGpsAccuracy(): number {
    const raw = Number(process.env.MAX_GPS_ACCURACY ?? 300);
    return Number.isFinite(raw) && raw > 0 ? raw : 300;
}

class AttendanceService {
    // helper: user bata employee profile nikalne
    static async getEmployeeByUserId(userId: string | undefined) {
        if (!userId) {
            throw { code: 401, message: "User is not authenticated" };
        }

        // platform admin ko employee profile hudaina (DB id hoina)
        if (!mongoose.isObjectIdOrHexString(userId)) {
            throw { code: 404, message: "Employee profile not found" };
        }

        const user = await UserModel.findById(userId).populate("employee");
        if (!user || !user.employee) {
            throw { code: 404, message: "Employee profile not found" };
        }

        const employee = await EmployeeModel.findById(user.employee);
        if (!employee) {
            throw { code: 404, message: "Employee not found" };
        }

        return { user, employee };
    }

    // helper: aaja ko date range (company timezone ma - container UTC bhaye pani server local time undaina)
    static async getTodayRange() {
        const now = new Date();
        const offset = timeZoneOffsetMinutes(COMPANY_TIMEZONE, now);
        const wall = wallClockParts(now, offset);
        return {
            today: now,
            start: tzInstant(offset, wall.year, wall.month, wall.day, 0),
            end: new Date(tzInstant(offset, wall.year, wall.month, wall.day, 1440).getTime() - 1),
            offset,
        };
    }

    // helper: GPS coordinates parse + accuracy check garne (common for both check-in & check-out)
    static parseGpsCoordinates(latitude: any, longitude: any, accuracy: any) {
        const limit = getMaxGpsAccuracy();
        const lat = Number(latitude);
        const lng = Number(longitude);
        // accuracy naauda (purano client) limit nai assume garne - pass hunchha
        const gpsAccuracy = accuracy === undefined || accuracy === null || accuracy === "" ? limit : Number(accuracy);

        if (Number.isNaN(lat) || Number.isNaN(lng) || Number.isNaN(gpsAccuracy)) {
            throw { code: 422, message: "Invalid GPS coordinates" };
        }

        if (gpsAccuracy > limit) {
            throw {
                code: 422,
                message: `GPS accuracy is too poor (±${Math.round(gpsAccuracy)}m, limit ±${limit}m). Please go outside / near a window, turn on High-accuracy location, wait 10-20s and retry.`,
                details: {
                    accuracy: Math.round(gpsAccuracy * 10) / 10,
                    limit,
                    hint: "Desktop Chrome WiFi/IP fix often gives 10km+ accuracy. Test on a real phone with GPS, or Chrome DevTools > Sensors > override location.",
                },
            };
        }

        return { lat, lng, gpsAccuracy };
    }

    // helper: branch fetch + location check garne
    static async resolveBranch(employee: any, branchId: any) {
        const branch = await BranchModel.findById(branchId || employee.branch || null);
        if (!branch) {
            throw { code: 404, message: "Assigned branch not found" };
        }
        if (!branch.latitude && !branch.longitude) {
            throw { code: 422, message: "Office location is not configured. Contact admin." };
        }
        return branch;
    }

    // helper: geofence validate garne - PDF rule: backend le independently calculate garxa (check-in ko lagi strict)
    static async validateGeofence(employee: any, branchId: any, latitude: any, longitude: any, accuracy: any) {
        const branch = await this.resolveBranch(employee, branchId);
        const { lat, lng, gpsAccuracy } = this.parseGpsCoordinates(latitude, longitude, accuracy);

        const employeePoint = { latitude: lat, longitude: lng };
        const officePoint = { latitude: Number(branch.latitude), longitude: Number(branch.longitude) };
        const distance = distanceInMeters(employeePoint, officePoint);
        const radius = Number(branch.geofenceRadius ?? 20);

        // GPS uncertainty lai account garne: even best-case ma (distance - accuracy) radius bhitra cha bhane accept
        // e.g. distance=300m, accuracy=150m → 300-150=150 <= radius → accept
        // e.g. distance=500m, accuracy=150m → 500-150=350 > radius → reject
        if (distance - gpsAccuracy > radius) {
            throw {
                code: 422,
                message: `You are approximately ${Math.round(distance)}m away from ${branch.name} (GPS accuracy: ±${Math.round(gpsAccuracy)}m). You must be within ${radius}m to mark attendance.`,
            };
        }

        return { branch, lat, lng, gpsAccuracy, distance, radius };
    }

    // helper: "HH:mm" string lai minutes (0..1439) ma parse garne
    static parseTimeToMinutes(time: string): number {
        const [hour, minute] = time.split(":").map(Number);
        return (Number.isFinite(hour) ? hour : 0) * 60 + (Number.isFinite(minute) ? minute : 0);
    }

    static async resolveShiftConfig(employee?: any) {
        const settings = await CompanySettingModel.findOne().lean();
        let shiftDoc: any = null;
        const shiftId = employee?.shift?._id || employee?.shift;
        if (shiftId && mongoose.isObjectIdOrHexString(String(shiftId))) {
            shiftDoc = await ShiftModel.findById(shiftId).lean();
        }

        const startTime = shiftDoc?.startTime || settings?.workingStartTime || "10:00";
        const endTime = shiftDoc?.endTime || settings?.workingEndTime || "18:00";
        const graceMinutes = shiftDoc?.lateGracePeriodMinutes ?? settings?.lateGracePeriodMinutes ?? 15;

        const startMin = this.parseTimeToMinutes(startTime);
        const endMin = this.parseTimeToMinutes(endTime);
        const shiftDuration = endMin > startMin ? endMin - startMin : 24 * 60 - startMin + endMin;

        const minimumWorkingMinutes =
            shiftDoc?.minimumWorkingMinutes ??
            settings?.minimumWorkingMinutes ??
            Math.max(60, Math.round(shiftDuration * 0.85));

        const rawHalfDay = Math.max(30, Math.round(shiftDuration * 0.5));
        const fallbackHalfDay =
            minimumWorkingMinutes > 30 && rawHalfDay >= minimumWorkingMinutes
                ? Math.max(30, Math.round(minimumWorkingMinutes * 0.5))
                : Math.min(rawHalfDay, minimumWorkingMinutes);

        const halfDayMinimumMinutes =
            shiftDoc?.halfDayMinimumMinutes ?? fallbackHalfDay;

        return {
            shiftId: shiftDoc?._id ?? null,
            shiftName: shiftDoc?.name || "Default Shift",
            startTime,
            endTime,
            graceMinutes,
            minimumWorkingMinutes,
            halfDayMinimumMinutes,
        };
    }

    // company settings / assigned shift + late check (overnight shift handle, timezone-safe)
    static async evaluateCheckInStatus(checkInTime: Date, employee?: any) {
        const cfg = await this.resolveShiftConfig(employee);
        const startTime = cfg.startTime;
        const endTime = cfg.endTime;
        const graceMinutes = cfg.graceMinutes;

        const startMinutes = this.parseTimeToMinutes(startTime);
        const endMinutes = this.parseTimeToMinutes(endTime);
        const overnight = endMinutes <= startMinutes;
        const offset = timeZoneOffsetMinutes(COMPANY_TIMEZONE, checkInTime);
        const wall = wallClockParts(checkInTime, offset);

        let shiftStart = tzInstant(offset, wall.year, wall.month, wall.day, startMinutes);
        if (overnight && endMinutes > 0) {
            const morningEnd = tzInstant(offset, wall.year, wall.month, wall.day, endMinutes);
            if (checkInTime.getTime() <= morningEnd.getTime() + 2 * 60 * 60 * 1000) {
                shiftStart = new Date(shiftStart.getTime() - 24 * 60 * 60 * 1000);
            }
        }

        const graceEnd = shiftStart.getTime() + graceMinutes * 60000;
        return checkInTime.getTime() > graceEnd ? "late" : "present";
    }

    static async findRecordForActiveShift(
        employeeId: any,
        shiftCfg: { startTime: string; endTime: string },
        start: Date,
        end: Date,
        now = new Date(),
        opts: { lean?: boolean; populateBranch?: boolean } = {},
    ) {
        let q: any = AttendanceModel.findOne({
            employee: employeeId,
            date: { $gte: start, $lte: end },
        });
        if (opts.populateBranch) q = q.populate("branch", "name latitude longitude geofenceRadius");
        if (opts.lean) q = q.lean();
        const todayRec = await q;
        if (todayRec) return todayRec;

        const startMin = this.parseTimeToMinutes(shiftCfg.startTime);
        const endMin = this.parseTimeToMinutes(shiftCfg.endTime);
        if (endMin > 0 && endMin <= startMin) {
            const offset = timeZoneOffsetMinutes(COMPANY_TIMEZONE, now);
            const wall = wallClockParts(now, offset);
            const nowMins = wall.minutesOfDay;
            if (nowMins < endMin + 120) {
                const yStart = new Date(new Date(start).getTime() - 24 * 60 * 60 * 1000);
                const yEnd = new Date(new Date(end).getTime() - 24 * 60 * 60 * 1000);
                let yq: any = AttendanceModel.findOne({
                    employee: employeeId,
                    date: { $gte: yStart, $lte: yEnd },
                });
                if (opts.populateBranch) yq = yq.populate("branch", "name latitude longitude geofenceRadius");
                if (opts.lean) yq = yq.lean();
                return await yq;
            }
        }

        return null;
    }

    // office end time pachhi check-in block garna (overnight shift handle)
    static async validateCheckInWindow(checkInTime: Date, employee?: any) {
        const cfg = await this.resolveShiftConfig(employee);
        const startTime = cfg.startTime;
        const endTime = cfg.endTime;

        const startMinutes = this.parseTimeToMinutes(startTime);
        const endMinutes = this.parseTimeToMinutes(endTime);
        const overnight = endMinutes <= startMinutes;
        const offset = timeZoneOffsetMinutes(COMPANY_TIMEZONE, checkInTime);
        const wall = wallClockParts(checkInTime, offset);

        const shiftStart = tzInstant(offset, wall.year, wall.month, wall.day, startMinutes);
        let officeEnd = tzInstant(offset, wall.year, wall.month, wall.day, endMinutes);

        if (overnight) {
            if (endMinutes === 0) {
                officeEnd = tzInstant(offset, wall.year, wall.month, wall.day, 24 * 60);
            } else if (checkInTime.getTime() >= shiftStart.getTime() - 2 * 60 * 60 * 1000) {
                officeEnd = new Date(officeEnd.getTime() + 24 * 60 * 60 * 1000);
            }
        }

        if (checkInTime.getTime() > officeEnd.getTime()) {
            throw {
                code: 422,
                message: `Shift time is over (${cfg.shiftName} ends at ${endTime}). Check-in is not allowed now. If you were present, request an attendance correction so HR can mark you present.`,
            };
        }
    }

    static resolveWeeklyHolidays(employee: any, settings: any): string[] {
        if (Array.isArray(employee?.weeklyHolidays)) {
            return employee.weeklyHolidays;
        }
        return Array.isArray(settings?.weeklyHolidays) ? settings.weeklyHolidays : ["saturday"];
    }

    // office closed (weekly holiday / company holiday) ma check-in/check-out block garne.
    // holiday ko scope (branch/department/gender) pani respect garxa - matlab aru branch/dept/gender
    // ko holiday le yo employee lai block gardaina (calendar logic sanga consistent).
    static async assertOfficeOpen(time = new Date(), employee?: any) {
        const settings = await CompanySettingModel.findOne().lean();
        const weeklyHolidays = this.resolveWeeklyHolidays(employee, settings);

        const offset = timeZoneOffsetMinutes(COMPANY_TIMEZONE, time);
        const wall = wallClockParts(time, offset);
        const dayStart = tzInstant(offset, wall.year, wall.month, wall.day, 0);
        const dayEnd = tzInstant(offset, wall.year, wall.month, wall.day, 1440);

        const dayName = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"][
            new Date(Date.UTC(wall.year, wall.month, wall.day)).getUTCDay()
        ];
        if (weeklyHolidays.includes(dayName)) {
            throw { code: 422, message: "Office is closed today (weekly holiday). Attendance cannot be marked." };
        }

        const holidays: any[] = await HolidayModel.find({
            startDate: { $lte: dayEnd },
            endDate: { $gte: dayStart },
        }).lean();

        // employee lai apply hune holiday matra (branch/dept/gender filter)
        const applicable = holidays.filter((h: any) => {
            if (h.gender && h.gender !== "both") {
                const empGender = employee?.gender || "other";
                if (h.gender !== empGender) return false;
            }
            if (h.appliesTo === "branch") {
                const empBranchId = String(employee?.branch ?? "");
                return (h.branches || []).some((b: any) => String(b._id ?? b) === empBranchId);
            }
            if (h.appliesTo === "department") {
                const empDeptId = String(employee?.department ?? "");
                return (h.departments || []).some((d: any) => String(d._id ?? d) === empDeptId);
            }
            if (h.appliesTo === "employee") {
                const empId = String(employee?._id ?? "");
                return (h.employees || []).some((e: any) => String(e._id ?? e) === empId);
            }
            return true;
        });

        if (applicable.length > 0) {
            const title = applicable[0].title;
            throw { code: 422, message: `Office is closed today (${title}). Attendance cannot be marked.` };
        }
    }

    // holiday scope filter - gender/branch/department/employee anusar (calendar + check-in block duitai)
    static filterApplicableHolidays(holidays: any[], employeeFull: any) {
        return (holidays || []).filter((h: any) => {
            if (h.gender && h.gender !== "both") {
                const empGender = employeeFull?.gender || "other";
                if (h.gender !== empGender) return false;
            }
            if (h.appliesTo === "branch") {
                const empBranchId = String((employeeFull?.branch as any)?._id ?? employeeFull?.branch ?? "");
                return (h.branches || []).some((b: any) => String(b._id ?? b) === empBranchId);
            }
            if (h.appliesTo === "department") {
                const empDeptId = String((employeeFull?.department as any)?._id ?? employeeFull?.department ?? "");
                return (h.departments || []).some((d: any) => String(d._id ?? d) === empDeptId);
            }
            if (h.appliesTo === "employee") {
                const empId = String(employeeFull?._id ?? "");
                return (h.employees || []).some((e: any) => String(e._id ?? e) === empId);
            }
            return true;
        });
    }

    // employee lai lagu hune company holiday nikalne
    static async getHolidayForEmployee(employeeId: any, start: Date, end: Date) {
        const employee = await EmployeeModel.findById(employeeId).lean();
        const holidays: any[] = await HolidayModel.find({
            startDate: { $lte: end },
            endDate: { $gte: start },
        }).lean();

        return holidays.find((h: any) => {
            if (h.gender && h.gender !== "both" && h.gender !== (employee?.gender || "other")) {
                return false;
            }
            if (h.appliesTo === "branch") {
                const branchId = String(employee?.branch ?? "");
                return (h.branches || []).some((b: any) => String(b._id ?? b) === branchId);
            }
            if (h.appliesTo === "department") {
                const departmentId = String(employee?.department ?? "");
                return (h.departments || []).some((d: any) => String(d._id ?? d) === departmentId);
            }
            if (h.appliesTo === "employee") {
                const empId = String(employee?._id ?? employeeId ?? "");
                return (h.employees || []).some((e: any) => String(e._id ?? e) === empId);
            }
            return true;
        }) || null;
    }

    static async checkIn(payload: any) {
        const { userId, latitude, longitude, accuracy } = payload;

        const { employee } = await this.getEmployeeByUserId(userId);

        const { today, start, end } = await this.getTodayRange();

        // joining date agadi check-in block
        if (employee.joiningDate) {
            const joiningDayStart = tzDayRange(employee.joiningDate).start;
            if (new Date(start).getTime() < joiningDayStart.getTime()) {
                throw {
                    code: 422,
                    message: "Cannot check in before employee joining date",
                };
            }
        }

        // office holiday ma check-in block (gender/branch/department scope anusar -
        // nalaagne holiday bhaye block hudaina, e.g. female-only male lai)
        const dayHoliday: any = await this.getHolidayForEmployee(employee._id, start, end);
        if (dayHoliday) {
            throw {
                code: 422,
                message: `Today is ${dayHoliday.title}. Office is closed - check-in is not allowed.`,
            };
        }

        // office end time pachhi check-in block (geofence bhanda pahile check)
        const checkInTime = new Date(); // server time nai use garxa
        await this.assertOfficeOpen(checkInTime, employee);
        await this.validateCheckInWindow(checkInTime, employee);

        // geofence validation - backend le nai decide garxa
        const geo = await this.validateGeofence(employee, employee.branch, latitude, longitude, accuracy);

        const shiftCfg = await this.resolveShiftConfig(employee);

        const existing = await this.findRecordForActiveShift(
            employee._id,
            shiftCfg,
            new Date(start),
            new Date(end),
            checkInTime,
        );

        const existingSessions: any[] = existing && Array.isArray((existing as any).sessions)
            ? [...(existing as any).sessions]
            : [];

        // Legacy support: migrate single checkIn/checkOut into sessions[0] if sessions array was empty
        if (existing && existing.checkIn?.time && existingSessions.length === 0) {
            const legacyDuration = existing.checkOut?.time
                ? Math.max(0, Math.round((new Date(existing.checkOut.time).getTime() - new Date(existing.checkIn.time).getTime()) / 60000))
                : 0;
            existingSessions.push({
                checkIn: existing.checkIn,
                checkOut: existing.checkOut?.time ? existing.checkOut : undefined,
                durationMinutes: legacyDuration,
            });
        }

        const hasOpenSession = existingSessions.some((s: any) => s?.checkIn?.time && !s?.checkOut?.time);
        if (hasOpenSession) {
            throw { code: 409, message: "You are already checked in. Please check out before checking in again." };
        }

        const geoPoint = {
            time: checkInTime,
            latitude: geo.lat,
            longitude: geo.lng,
            accuracy: geo.gpsAccuracy,
            distance: Math.round(geo.distance * 10) / 10,
        };

        const shiftCfgTop = await this.resolveShiftConfig(employee);

        if (existing && existing.checkIn?.time) {
            // Subsequent session check-in (e.g., returning from break)
            existingSessions.push({
                checkIn: geoPoint,
                durationMinutes: 0,
            });
            (existing as any).sessions = existingSessions;
            if (!(existing as any).shift && shiftCfgTop.shiftId) {
                (existing as any).shift = shiftCfgTop.shiftId;
            }
            if (existing.status === "absent") {
                existing.status = (await this.evaluateCheckInStatus(new Date(existing.checkIn.time), employee)) as any;
            }
            if ((existing as any).earlyLeaveStatus !== "approved") {
                (existing as any).earlyLeaveStatus = "none";
                (existing as any).earlyLeaveReason = "";
            }
            await existing.save();
            return existing;
        }

        const status = await this.evaluateCheckInStatus(checkInTime, employee);

        const record = await AttendanceModel.findOneAndUpdate(
            {
                employee: employee._id,
                date: { $gte: start, $lte: end },
            },
            {
                employee: employee._id,
                branch: geo.branch._id,
                shift: shiftCfgTop.shiftId || null,
                date: new Date(start),
                checkIn: geoPoint,
                sessions: [{ checkIn: geoPoint, durationMinutes: 0 }],
                status,
                workingMinutes: 0,
            },
            {
                new: true,
                upsert: true,
                setDefaultsOnInsert: true,
            },
        );

        // check-in notification (late bhaye late notification)
        await NotificationService.notifyCheckIn(employee._id.toString(), status === "late");

        // super_admin/hr_admin + direct manager lai pani notify garne
        NotificationService.notifyAdminsCheckIn(employee._id.toString(), employee.name, checkInTime, geo.distance, status === "late");

        return record;
    }

    static async checkOut(userId: string | undefined, payload: any) {
        const { latitude, longitude, accuracy, reason } = payload;

        const { employee } = await this.getEmployeeByUserId(userId);

        const { start, end } = await this.getTodayRange();
        const shiftCfgPre = await this.resolveShiftConfig(employee);

        const record = await this.findRecordForActiveShift(
            employee._id,
            shiftCfgPre,
            new Date(start),
            new Date(end),
            new Date(),
        );

        if (!record || !record.checkIn?.time) {
            throw { code: 404, message: "No check-in record found for today" };
        }

        // office closed (holiday/weekend) ma checkout block (overnight shift ko lagi check-in date check)
        await this.assertOfficeOpen(new Date(record.date || Date.now()), employee);

        const sessions: any[] = Array.isArray((record as any).sessions) ? [...(record as any).sessions] : [];
        if (sessions.length === 0 && record.checkIn?.time) {
            sessions.push({
                checkIn: record.checkIn,
                checkOut: record.checkOut?.time ? record.checkOut : undefined,
                durationMinutes: record.checkOut?.time
                    ? Math.max(0, Math.round((new Date(record.checkOut.time).getTime() - new Date(record.checkIn.time).getTime()) / 60000))
                    : 0,
            });
        }

        const openIndex = sessions.findIndex((s: any) => s?.checkIn?.time && !s?.checkOut?.time);
        if (openIndex === -1) {
            throw { code: 409, message: "No active check-in session found. Check in again first." };
        }

        // checkout pani check-in jastai strict geofence - check-in branch kai office vitra huna parcha
        const geo = await this.validateGeofence(employee, record.branch, latitude, longitude, accuracy);

        const checkOutTime = new Date(); // server time
        const sessionInTime = new Date(sessions[openIndex].checkIn.time);
        const sessionMinutes = Math.max(0, Math.round((checkOutTime.getTime() - sessionInTime.getTime()) / 60000));

        const geoOutPoint = {
            time: checkOutTime,
            latitude: geo.lat,
            longitude: geo.lng,
            accuracy: geo.gpsAccuracy,
            distance: Math.round(geo.distance * 10) / 10,
        };

        sessions[openIndex] = {
            ...sessions[openIndex],
            checkOut: geoOutPoint,
            durationMinutes: sessionMinutes,
        };

        const workingMinutes = sessions.reduce((sum: number, s: any) => sum + (Number(s.durationMinutes) || 0), 0);

        const shiftCfg = await this.resolveShiftConfig(employee);
        const firstCheckInTime = new Date(record.checkIn.time);

        let status: any;
        if (workingMinutes >= shiftCfg.minimumWorkingMinutes) {
            status = await this.evaluateCheckInStatus(firstCheckInTime, employee);
            (record as any).earlyLeaveStatus = "none";
        } else if (workingMinutes >= shiftCfg.halfDayMinimumMinutes) {
            status = "half_day";
            (record as any).earlyLeaveStatus = "none";
        } else {
            status = "absent";
            const cleanReason = typeof reason === "string" ? reason.trim() : "";
            if (cleanReason) {
                (record as any).earlyLeaveReason = cleanReason;
                (record as any).earlyLeaveStatus = "pending";
            } else if ((record as any).earlyLeaveStatus !== "pending") {
                (record as any).earlyLeaveStatus = "none";
            }
        }

        record.checkOut = geoOutPoint;
        (record as any).sessions = sessions;
        record.workingMinutes = workingMinutes;
        record.status = status;

        await record.save();

        if ((record as any).earlyLeaveStatus === "pending" && (record as any).earlyLeaveReason) {
            try {
                const admins = await UserModel.find({
                    role: { $in: ["super_admin", "hr_admin"] },
                    status: "active",
                }).select("_id").lean();

                const recipientIds = new Set<string>(admins.map((u: any) => u._id.toString()));
                if (employee.manager) {
                    const mgrUser = await UserModel.findOne({
                        employee: employee.manager,
                        status: "active",
                    }).select("_id").lean();
                    if (mgrUser?._id) {
                        recipientIds.add(mgrUser._id.toString());
                    }
                }

                const empName = employee.name || "Employee";
                await Promise.all(
                    Array.from(recipientIds).map((uid) =>
                        NotificationService.createNotification(
                            uid,
                            "Early Check-Out Reason Submitted",
                            `${empName} checked out early (${workingMinutes} mins worked) with reason: "${(record as any).earlyLeaveReason}". Review in Attendance.`,
                            "early_checkout",
                        ),
                    ),
                );
            } catch {
                // notification failure shouldn't block checkout
            }
        }

        // check-out notification
        await NotificationService.notifyCheckOut(employee._id.toString(), workingMinutes);

        // super_admin/hr_admin + direct manager lai pani notify garne
        NotificationService.notifyAdminsCheckOut(employee._id.toString(), employee.name, checkOutTime, workingMinutes);

        return record;
    }

    // printed branch QR + GPS geofence scan (10 min cooldown prevents accidental double-scan check-out)
    static async qrScanAttendance(userId: string | undefined, payload: any) {
        const { qrToken, latitude, longitude, accuracy, reason } = payload;

        const { employee } = await this.getEmployeeByUserId(userId);

        const scannedBranch: any = await BranchModel.findOne({
            qrToken: String(qrToken || "").trim(),
            status: "active",
        }).lean();

        if (!scannedBranch) {
            throw { code: 422, message: "Invalid or expired branch QR code" };
        }

        if (!employee.branch || String(employee.branch) !== String(scannedBranch._id)) {
            throw {
                code: 422,
                message: `This QR code belongs to ${scannedBranch.name}, which is not your assigned branch.`,
            };
        }

        const { start, end } = await this.getTodayRange();
        const shiftCfg = await this.resolveShiftConfig(employee);
        const existing = await this.findRecordForActiveShift(
            employee._id,
            shiftCfg,
            new Date(start),
            new Date(end),
            new Date(),
            { lean: true },
        );

        const sessions: any[] = existing && Array.isArray((existing as any).sessions) ? (existing as any).sessions : [];
        const openSession = sessions.find((s: any) => s?.checkIn?.time && !s?.checkOut?.time)
            || (existing?.checkIn?.time && !existing?.checkOut?.time && sessions.length === 0
                ? { checkIn: existing.checkIn }
                : null);

        if (!openSession) {
            // Check 2-minute cooldown after last check-out to prevent accidental double-scan
            const lastOutTime = sessions.length > 0
                ? sessions[sessions.length - 1]?.checkOut?.time
                : existing?.checkOut?.time;
            if (lastOutTime) {
                const CHECKIN_COOLDOWN_MS = 2 * 60 * 1000;
                const elapsedSinceOut = Date.now() - new Date(lastOutTime).getTime();
                if (elapsedSinceOut < CHECKIN_COOLDOWN_MS) {
                    const remMin = Math.max(1, Math.ceil((CHECKIN_COOLDOWN_MS - elapsedSinceOut) / 60000));
                    throw {
                        code: 429,
                        message: `You just checked out. Please wait ${remMin} minute(s) before scanning to check in again.`,
                    };
                }
            }
            const record = await this.checkIn({ userId, latitude, longitude, accuracy });
            return { action: "check_in" as const, branchName: scannedBranch.name, record };
        }

        const COOLDOWN_MS = 1 * 60 * 1000;
        const elapsedMs = Date.now() - new Date(openSession.checkIn.time).getTime();
        if (elapsedMs < COOLDOWN_MS) {
            const remainingMin = Math.max(1, Math.ceil((COOLDOWN_MS - elapsedMs) / 60000));
            const checkInFormatted = new Date(openSession.checkIn.time).toLocaleTimeString("en-US", {
                hour: "numeric",
                minute: "2-digit",
                timeZone: COMPANY_TIMEZONE,
            });
            throw {
                code: 429,
                message: `You already checked in at ${checkInFormatted}. Please wait ${remainingMin} more minute(s) before scanning to check out.`,
            };
        }

        const record = await this.checkOut(userId, { latitude, longitude, accuracy, reason });
        return { action: "check_out" as const, branchName: scannedBranch.name, record };
    }

    // aaja ko attendance status (check-in gare ki nai, checkout bhayo ki nai)
    static async getTodayStatus(userId: string | undefined) {
        const { employee } = await this.getEmployeeByUserId(userId);

        const { start, end } = await this.getTodayRange();
        const shiftConfig = await this.resolveShiftConfig(employee);
        const record = await this.findRecordForActiveShift(
            employee._id,
            shiftConfig,
            new Date(start),
            new Date(end),
            new Date(),
            { lean: true, populateBranch: true },
        );

        const sessions: any[] = record && Array.isArray((record as any).sessions) && (record as any).sessions.length > 0
            ? (record as any).sessions
            : record?.checkIn?.time
                ? [{
                    checkIn: record.checkIn,
                    checkOut: record.checkOut?.time ? record.checkOut : undefined,
                    durationMinutes: record.workingMinutes || 0,
                }]
                : [];

        const hasOpenSession = sessions.some((s: any) => s?.checkIn?.time && !s?.checkOut?.time);

        return {
            today: record ?? null,
            checkedIn: !!(record?.checkIn?.time),
            checkedOut: !!(record?.checkOut?.time) && !hasOpenSession,
            hasOpenSession,
            sessions,
            shiftConfig,
        };
    }

    static async reviewEarlyLeave(
        attendanceId: string,
        decision: "approved" | "rejected",
        reviewerId: string,
        approvedStatus: "half_day" | "present" = "half_day",
    ) {
        const record = await AttendanceModel.findById(attendanceId);
        if (!record) {
            throw { code: 404, message: "Attendance record not found" };
        }

        (record as any).earlyLeaveStatus = decision;
        (record as any).earlyLeaveReviewedBy = reviewerId;
        if (decision === "approved") {
            record.status = approvedStatus === "present" ? "present" : "half_day";
        } else if (decision === "rejected") {
            record.status = "absent";
        }
        await record.save();

        try {
            const empUserId = await NotificationService.getUserIdFromEmployee(record.employee.toString());
            if (empUserId) {
                const statusLabel = approvedStatus === "present" ? "Full Day (Present)" : "Half Day";
                await NotificationService.createNotification(
                    empUserId,
                    decision === "approved" ? "Early Leave Approved" : "Early Leave Rejected",
                    decision === "approved"
                        ? `Your early check-out reason was approved and your attendance was updated to ${statusLabel}.`
                        : "Your early check-out reason was rejected and your attendance remains Absent.",
                    "early_checkout",
                );
            }
        } catch {
            // ignore notification failure
        }

        return record;
    }

    static async getMyAttendance(userId: string | undefined) {
        const { employee } = await this.getEmployeeByUserId(userId);
        return await AttendanceModel.find({ employee: employee._id }).sort({ date: -1 }).limit(60).lean();
    }

    // monthly calendar data - attendance + holidays + events + leave sabai merge garera pathaune
    static async getMyMonthlyCalendar(userId: string | undefined, year: number, month: number) {
        const { employee } = await this.getEmployeeByUserId(userId);

        // month: 1-12 (JS Date month 0-11 ho so -1)
        const totalDays = new Date(year, month, 0).getDate();
        const firstDayStr = `${year}-${String(month).padStart(2, "0")}-01`;
        const lastDayStr = `${year}-${String(month).padStart(2, "0")}-${String(totalDays).padStart(2, "0")}`;
        const startDate = tzDayRange(firstDayStr).start;
        const endDate = tzDayRange(lastDayStr).end;

        const [records, holidays, leaves] = await Promise.all([
            AttendanceModel.find({
                employee: employee._id,
                date: { $gte: startDate, $lte: endDate },
            }).lean(),
            HolidayModel.find({
                startDate: { $lte: endDate },
                endDate: { $gte: startDate },
            }).lean(),
            LeaveRequestModel.find({
                employee: employee._id,
                status: "approved",
                startDate: { $lte: endDate },
                endDate: { $gte: startDate },
            }).lean(),
        ]);

        // branch/department/gender chahiyo - scope-specific holiday filter ko lagi
        const employeeFull = await EmployeeModel.findById(employee._id)
            .populate("branch")
            .populate("department")
            .lean();

        // employee join bhaye pachi ko din matra "absent" count huncha.
        // joiningDate nabhaye created date lai base manaune (naya user ma 7 absent auto na dekhau).
        const empStartRaw: any = (employeeFull as any)?.joiningDate || (employeeFull as any)?.createdAt;
        const empStartKey = empStartRaw && !Number.isNaN(new Date(empStartRaw).getTime())
            ? tzDayRange(new Date(empStartRaw)).dateKey
            : null;

        // employee lai apply hune holiday matra (branch/dept/gender filter)
        const applicableHolidays = AttendanceService.filterApplicableHolidays(holidays, employeeFull);

        // settings + employee-specific weekly holidays nikalne
        const settings = await CompanySettingModel.findOne().lean();
        const weeklyHolidays = this.resolveWeeklyHolidays(employeeFull, settings);

        const todayKey = tzDayRange(new Date()).dateKey;

        const days: any[] = [];

        for (let d = 1; d <= totalDays; d++) {
            const date = new Date(Date.UTC(year, month - 1, d));
            const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

            // yo din ko range (multi-day holiday match garna)
            const { start: dayStart, end: dayEnd } = tzDayRange(dateKey);

            const record = records.find((r: any) => {
                if (!r.date) return false;
                return tzDayRange(new Date(r.date)).dateKey === dateKey;
            });

            const holiday = applicableHolidays.find((h: any) => {
                const hs = new Date(h.startDate);
                const he = new Date(h.endDate);
                return hs <= dayEnd && he >= dayStart;
            });

            const onLeave = leaves.some((l: any) => {
                const lsKey = tzDayRange(new Date(l.startDate)).dateKey;
                const leKey = tzDayRange(new Date(l.endDate)).dateKey;
                return dateKey >= lsKey && dateKey <= leKey;
            });

            const dayName = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"][date.getUTCDay()];

            let status = "none";
            if (holiday) status = "holiday";
            else if (onLeave) status = "leave";
            else if (record) status = record.status;
            else if (weeklyHolidays.includes(dayName)) status = "weekend";
            else if (dateKey < todayKey) {
                // join hune aghi ko din pani absent chaina - "none" (no data) hunxa
                status = empStartKey && dateKey < empStartKey ? "none" : "absent";
            }

            // join aghiko din ma auto-baneko record (check-in/out bina ko absent/
            // leave) lai pani count nagarne - naya employee ko rate 0 bata start huncha.
            // Real activity (check-in/out bhayeko) bhaye dekhaune.
            const hasActivity = !!(record?.checkIn?.time || record?.checkOut?.time);
            if (empStartKey && dateKey < empStartKey && !hasActivity) status = "none";

            days.push({
                date: dateKey,
                status,
                checkIn: record?.checkIn ?? null,
                checkOut: record?.checkOut ?? null,
                workingMinutes: record?.workingMinutes ?? 0,
                holidayTitle: holiday?.title ?? null,
            });
        }

        return { days, weeklyHolidays };
    }

    // monthly attendance rate
    static async getMyAttendanceRate(userId: string | undefined, year: number, month: number) {
        const calendar = await this.getMyMonthlyCalendar(userId, year, month);

        const counts: Record<string, number> = {
            present: 0, absent: 0, late: 0, leave: 0, holiday: 0, weekend: 0, half_day: 0,
        };
        let workingDays = 0;

        for (const day of calendar.days) {
            if (day.status === "holiday" || day.status === "weekend") continue;
            // "none" = future / join-bhanda-aghiko / aaja unrecorded - count nagarne.
            // yasle naya user ma false absent dekhaudaina ra holiday/weeekend workdays ma chaina.
            if (day.status === "none") continue;
            workingDays++;
            if (counts[day.status] !== undefined) counts[day.status]++;
        }

        // present ma late pani count hunxa (attendance rate ko lagi)
        const presentDays = counts.present + counts.late + counts.half_day;
        const rate = workingDays > 0 ? Number(((presentDays / workingDays) * 100).toFixed(2)) : 0;

        return {
            year, month, workingDays, ...counts, presentDays, rate,
        };
    }

    static async getAttendanceList(filters: any = {}, teamEmployeeIds?: string[]) {
        const query: any = {};

        if (filters.date) {
            const { start, end } = tzDayRange(String(filters.date));
            query.date = { $gte: start, $lte: end };
        }
        if (filters.branchId) query.branch = filters.branchId;
        if (filters.status) query.status = filters.status;

        // employee/department/designation filter - attendance ma employee ref bata hereko
        if (filters.employeeId) {
            // manager ko lagi: team bahira ko employee filter allowed chaina
            if (teamEmployeeIds && !teamEmployeeIds.includes(String(filters.employeeId))) {
                return [];
            }
            query.employee = filters.employeeId;
        } else if (filters.departmentId || filters.designationId) {
            const empQuery: any = {};
            if (filters.departmentId) empQuery.department = filters.departmentId;
            if (filters.designationId) empQuery.designation = filters.designationId;
            let employeeIds = await EmployeeModel.find(empQuery).distinct("_id");
            // manager ko lagi team sanga intersect garne
            if (teamEmployeeIds && teamEmployeeIds.length) {
                employeeIds = employeeIds.filter((id: any) =>
                    teamEmployeeIds.includes(id.toString()),
                );
            }
            if (employeeIds.length === 0) {
                return [];
            }
            query.employee = { $in: employeeIds };
        } else if (teamEmployeeIds && teamEmployeeIds.length) {
            query.employee = { $in: teamEmployeeIds };
        }

        return await AttendanceModel
            .find(query)
            .populate({
                path: "employee",
                select: "name employeeId email department designation shift",
                populate: [
                    { path: "department", select: "name code" },
                    { path: "designation", select: "name" },
                    { path: "shift", select: "name startTime endTime" },
                ],
            })
            .populate("branch", "name code")
            .populate("shift", "name startTime endTime")
            .sort({ date: -1 })
            .limit(200)
            .lean();
    }

    static async getAttendanceSummary(scope: { teamIds?: string[]; branchId?: string | null } = {}) {
        const { start, end } = await this.getTodayRange();

        const employeeFilter: any = { status: "active" };
        const recordFilter: any = { date: { $gte: start, $lte: end } };
        const leaveFilter: any = {
            status: "approved",
            startDate: { $lte: end },
            endDate: { $gte: start },
        };

        // manager: direct reports team matra; hr_admin: aafno branch matra
        if (scope.teamIds && scope.teamIds.length) {
            employeeFilter._id = { $in: scope.teamIds };
            recordFilter.employee = { $in: scope.teamIds };
            leaveFilter.employee = { $in: scope.teamIds };
        } else if (scope.branchId) {
            employeeFilter.branch = scope.branchId;
            recordFilter.branch = scope.branchId;
            const branchEmpIds = await EmployeeModel.find({ branch: scope.branchId }).distinct("_id");
            leaveFilter.employee = { $in: branchEmpIds };
        }

        // total employees - system accounts (hr_admin/manager/super_admin) ko linked record hataune
        const employeeExtra = { ...employeeFilter };
        delete employeeExtra.status;
        const [totalEmployees, attendanceRecords, onLeaveCount] = await Promise.all([
            countActualEmployees(employeeExtra),
            AttendanceModel.find(recordFilter).lean(),
            LeaveRequestModel.countDocuments(leaveFilter),
        ]);

        const presentToday = attendanceRecords.filter((r: any) => ["present", "late", "half_day"].includes(r.status)).length;
        const lateToday = attendanceRecords.filter((r: any) => r.status === "late").length;
        const currentlyWorking = attendanceRecords.filter((r: any) => {
            const sessions = Array.isArray(r.sessions) ? r.sessions : [];
            const isOpen =
                sessions.length > 0
                    ? sessions.some((s: any) => s?.checkIn?.time && !s?.checkOut?.time)
                    : !!(r.checkIn?.time && !r.checkOut?.time);
            return isOpen && ["present", "late"].includes(r.status);
        }).length;

        return {
            totalEmployees,
            presentToday,
            absentToday: Math.max(0, totalEmployees - presentToday - onLeaveCount),
            onLeave: onLeaveCount,
            lateToday,
            currentlyWorking,
        };
    }

    // manually mark attendance
    static async markAttendance(data: any) {
        const { employee, date, status, checkInTime, checkOutTime, workingMinutes } = data;

        if (!employee || !date) {
            throw { code: 422, message: "Employee and date are required" };
        }

        const { start: dayStart, end: dayEnd } = tzDayRange(date);

        const emp: any = await EmployeeModel.findById(employee).select("branch joiningDate name employeeId");
        if (!emp) {
            throw { code: 404, message: "Employee not found" };
        }
        if (!emp.branch) {
            throw { code: 422, message: "Employee has no branch assigned" };
        }

        // joining date agadi attendance mark garda admin override + reason compulsory
        if (emp.joiningDate) {
            const joiningDayStart = tzDayRange(emp.joiningDate).start;
            if (dayStart.getTime() < joiningDayStart.getTime()) {
                const formattedJoining = emp.joiningDate instanceof Date
                    ? emp.joiningDate.toISOString().split("T")[0]
                    : String(emp.joiningDate);
                if (!data.allowPreJoiningOverride) {
                    throw {
                        code: 422,
                        message: `Selected date is before employee joining date (${formattedJoining}). Admin override required.`,
                        requiresOverride: true,
                        joiningDate: formattedJoining,
                    };
                }
                const reason = String(data.overrideReason || data.reason || "").trim();
                if (!reason) {
                    throw {
                        code: 422,
                        message: "Reason is required when overriding attendance before joining date",
                    };
                }
            }
        }

        const checkIn = parseTimeOnDate(date, checkInTime);
        const checkOut = parseTimeOnDate(date, checkOutTime);

        if (checkIn && checkOut && checkOut.getTime() < checkIn.getTime()) {
            throw { code: 422, message: "Check-out time must be after check-in time" };
        }

        let minutes = Number(workingMinutes);
        if (Number.isNaN(minutes) && checkIn && checkOut) {
            minutes = Math.max(0, Math.round((checkOut.getTime() - checkIn.getTime()) / 60000));
        }
        if (Number.isNaN(minutes)) minutes = 0;

        let finalStatus = status;
        if (!finalStatus) {
            if (checkIn && checkOut) finalStatus = "present";
            else if (checkIn) finalStatus = "missing_checkout";
            else finalStatus = "present";
        }

        return await AttendanceModel.findOneAndUpdate(
            { employee, date: { $gte: dayStart, $lte: dayEnd } },
            {
                employee,
                branch: emp.branch,
                date: dayStart,
                ...(checkIn ? { checkIn: { time: checkIn } } : {}),
                ...(checkOut ? { checkOut: { time: checkOut } } : {}),
                status: finalStatus,
                workingMinutes: minutes,
            },
            { new: true, upsert: true, setDefaultsOnInsert: true },
        );
    }

    // single attendance record get garne (edit ko lagi)
    static async getAttendanceById(id: string) {
        return await AttendanceModel.findById(id)
            .populate("employee", "name employeeId email")
            .populate("branch", "name code")
            .lean();
    }

    // update existing attendance
    static async updateAttendance(id: string, data: any) {
        const record: any = await AttendanceModel.findById(id);
        if (!record) {
            throw { code: 404, message: "Attendance record not found" };
        }

        if (data.status !== undefined && data.status !== "") record.status = data.status;

        if (data.checkInTime !== undefined) {
            record.checkIn = {
                ...(record.checkIn?._doc ?? record.checkIn ?? {}),
                time: parseTimeOnDate(record.date, data.checkInTime),
            };
        }

        if (data.checkOutTime !== undefined) {
            record.checkOut = {
                ...(record.checkOut?._doc ?? record.checkOut ?? {}),
                time: parseTimeOnDate(record.date, data.checkOutTime),
            };
        }

        if (record.checkIn?.time && record.checkOut?.time) {
            const inTime = new Date(record.checkIn.time).getTime();
            const outTime = new Date(record.checkOut.time).getTime();
            if (outTime < inTime) {
                throw { code: 422, message: "Check-out time must be after check-in time" };
            }
            if (data.workingMinutes === undefined) {
                record.workingMinutes = Math.max(0, Math.round((outTime - inTime) / 60000));
            }
        }

        if (data.workingMinutes !== undefined) {
            record.workingMinutes = Number(data.workingMinutes) || 0;
        }

        await record.save();
        return record;
    }
}

export default AttendanceService;
