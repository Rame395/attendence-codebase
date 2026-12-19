import crypto from "crypto";
import BranchModel from "../model/BranchModel.js";

const generateQrToken = () => crypto.randomBytes(24).toString("hex");

class BranchService {
    static async getAllBranches() {
        return await BranchModel.find().sort({ createdAt: -1 });
    }

    static async getBranchById(id: string) {
        return await BranchModel.findById(id);
    }

    static async createBranch(data: any) {
        return await BranchModel.create({
            ...data,
            qrToken: data.qrToken || generateQrToken(),
        });
    }

    static async ensureQrToken(id: string) {
        const branch: any = await BranchModel.findById(id);
        if (!branch) return null;
        if (!branch.qrToken) {
            branch.qrToken = generateQrToken();
            await branch.save();
        }
        return branch;
    }

    static async regenerateQrToken(id: string, updatedBy?: string | null) {
        const branch = await BranchModel.findByIdAndUpdate(
            id,
            { qrToken: generateQrToken(), ...(updatedBy ? { updatedBy } : {}) },
            { new: true },
        );
        return branch;
    }

    static async updateBranch(id: string, data: any) {
        return await BranchModel.findByIdAndUpdate(id, data, {
            new: true,
            runValidators: true,
        });
    }

    static async deleteBranch(id: string) {
        return await BranchModel.findByIdAndDelete(id);
    }
}

export default BranchService;
