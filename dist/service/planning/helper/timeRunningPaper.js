"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculateTimeRunning = exports.updateSortPlanning = void 0;
const sequelize_1 = require("sequelize");
const planningPaper_1 = require("../../../models/planning/planningPaper");
const timeOverflowPlanning_1 = require("../../../models/planning/timeOverflowPlanning");
const appError_1 = require("../../../utils/appError");
const crud_helper_repository_1 = require("../../../repository/helper/crud.helper.repository");
const labelFields_1 = require("../../../assets/labelFields");
//Công thức tính thời gian: time = (Thời gian A/B + (tổng dài / tốc độ)) / (hiệu suất / 100)
// Trong đó:
// A: Thời gian thay đổi kích thước (phút) (nếu đơn đầu tiên trong ngày thì luôn tính thời gian thay đổi kích thước (30p))
// B: Thời gian thay đổi cùng kích thước (phút) (nếu đơn cùng khổ ghép với đơn trước đó thì tính thời gian này (5p), ngược lại tính thời gian thay đổi kích thước)
// Tổng dài: tổng dài cần chạy (mét) = (số lượng chạy * dài khổ) / số con
// Tốc độ: tốc độ máy theo lớp giấy (mét/phút) -> lấy từ thông số máy
// Hiệu suất: hiệu suất máy (%)
//công thức phế liệu: totalLoss = flute.E + flute.B + flute.C + flute.E2 + haoPhi + knife + bottom;
//Trong đó: gkTh = ghepKho / 100, định lượng (MA115) -> 115/1000
//Mặt E, E2, B, C -> gkTh * waveCrest * định lượng
//Sóng E, E2, B, C -> gkTh * waveCrest * định lượng * hệ số sóng (lấy từ thông số máy)
//Đáy = flute.E + flute.B + flute.C + softLiner (lớp cuối cùng)
//Dao = oneM2WaveCrestSoft * lossInSheetingAndSlitting
//Hao phí = totalLength * oneM2WaveCrest * (SoftlossInProcess / 100)
//totalLength = runningPlan / numberChild;
//oneM2WaveCrestSoft = bottom / wasteNorm.waveCrestSoft;
const updateSortPlanning = async (updateIndex, transaction) => {
    const updates = updateIndex
        .filter((item) => item.sortPlanning)
        .map((item) => crud_helper_repository_1.CrudHelper.updateData({
        model: planningPaper_1.PlanningPaper,
        data: { sortPlanning: item.sortPlanning },
        options: {
            where: { planningId: item.planningId, status: { [sequelize_1.Op.ne]: "complete" } },
            transaction,
        },
    }));
    await Promise.all(updates);
};
exports.updateSortPlanning = updateSortPlanning;
const calculateTimeRunning = async ({ plannings, machineMap, machine, dayStart, timeStart, totalTimeWorking, transaction, }) => {
    try {
        const updated = [];
        const currentDay = new Date(dayStart);
        const [hh, mm] = timeStart.split(":").map(Number);
        const currentTime = new Date(currentDay);
        currentTime.setHours(hh, mm, 0, 0);
        let lastGhepKho = null;
        let loopTime = currentTime;
        let loopDay = currentDay;
        // Tính từng đơn
        for (let i = 0; i < plannings.length; i++) {
            const planning = plannings[i];
            if (planning.status === "complete")
                continue;
            const data = await calculateTimeForOnePlanning({
                planning,
                machine,
                machineMap,
                currentTime: loopTime,
                currentDay: loopDay,
                timeStart,
                totalTimeWorking,
                lastGhepKho,
                transaction,
                isFirst: i === 0,
            });
            loopTime = data.nextTime;
            loopDay = data.nextDay;
            lastGhepKho = data.ghepKho ?? null;
            updated.push(data.result);
        }
        return updated;
    }
    catch (error) {
        if (error instanceof appError_1.AppError)
            throw error;
        throw appError_1.AppError.ServerError("Failed to calculate time running", undefined, error);
    }
};
exports.calculateTimeRunning = calculateTimeRunning;
// HÀM CHÍNH: Tính toán thời gian
const calculateTimeForOnePlanning = async ({ planning, machine, machineMap, currentTime, currentDay, timeStart, totalTimeWorking, lastGhepKho, transaction, isFirst, }) => {
    try {
        const { planningId, runningPlan, ghepKho, Order } = planning;
        const dvt = planning.Order?.dvt;
        const isKgOrCuon = dvt === "Kg" || dvt === "Cuộn";
        const isCuon = dvt === "Cuộn";
        // Nếu là đơn vị "Cuộn", ép hệ thống mượn cấu hình máy của hệ "Kg"
        const activeMachine = isKgOrCuon ? machineMap.kg : machineMap.m2;
        // console.log(`dvt: ${planning.Order?.dvt}`);
        // console.log(`active machine: ${JSON.stringify(activeMachine)}`);
        // console.log(`==========================================`);
        if (!activeMachine) {
            throw appError_1.AppError.BadRequest(`Thiếu cấu hình đơn vị tính cho máy ${machine}`);
        }
        //total length
        const lengthPaper = planning.lengthPaperPlanning / 100;
        const numberChild = Order?.numberChild || 1;
        let totalLength = 0;
        if (isKgOrCuon) {
            if (isCuon) {
                // Nếu là đơn vị Cuộn, quy đổi số lượng chạy (runningPlan) của lượt này ra Kg
                // Lưu ý: Ở đây dùng runningPlan vì nó là sản lượng thực tế đang tính toán cho block này.
                // Nếu bác muốn lấy hẳn gốc từ Order thì đổi thành: (Order?.quantityManufacture || 0) * 12
                totalLength = runningPlan * 12;
            }
            else {
                totalLength = runningPlan;
            }
        }
        else {
            totalLength = (runningPlan * lengthPaper) / numberChild;
        }
        //get speed
        const flute = Order?.flute || "3B";
        const speed = getSpeed(flute, machine, activeMachine);
        const performance = activeMachine.machinePerformance;
        if (!performance || performance <= 0) {
            throw appError_1.AppError.BadRequest(`Invalid machine performance for ${machine}`, "INVALID_MACHINE_CONFIG");
        }
        //check same size
        const isSameSize = lastGhepKho && ghepKho === lastGhepKho;
        let changeTime = 0;
        if ((0, labelFields_1.isRollPaperMachine)(machine)) {
            changeTime = activeMachine.timeChangeSize;
        }
        else if (isFirst) {
            changeTime = activeMachine.timeChangeSize;
        }
        else {
            // Áp dụng logic cùng khổ/khác khổ cho cả đơn mét và đơn kg
            changeTime = isSameSize ? activeMachine.timeChangeSameSize : activeMachine.timeChangeSize;
        }
        const productionMinutes = Math.ceil((changeTime + totalLength / speed) / (performance / 100));
        // --- Tính thời gian kết thúc ---
        let tempEnd = new Date(currentTime);
        tempEnd.setMinutes(tempEnd.getMinutes() + productionMinutes);
        let extraBreak = isDuringBreak(currentTime, tempEnd);
        let predictedEnd = new Date(currentTime);
        predictedEnd.setMinutes(predictedEnd.getMinutes() + productionMinutes + extraBreak);
        // --- Kiểm tra nhảy ca & Tràn giờ ---
        const [h, m] = timeStart.split(":").map(Number);
        // Tìm mốc bắt đầu của "Ngày sản xuất" chứa currentTime
        let startOfWork = new Date(currentTime);
        startOfWork.setHours(h, m, 0, 0);
        if (currentTime < startOfWork) {
            startOfWork.setDate(startOfWork.getDate() - 1);
        }
        // Mốc kết thúc của "Ngày sản xuất" đó
        let endOfWork = new Date(startOfWork);
        endOfWork.setHours(startOfWork.getHours() + totalTimeWorking);
        let hasOverFlow = false;
        if (totalTimeWorking >= 24) {
            hasOverFlow = false;
            /**
             * Nếu giờ kết thúc (predictedEnd) là 05:00 sáng (hôm sau) mà timeStart là 06:00
             * thì cái 05:00 đó vẫn thuộc về "Ngày sản xuất" của hôm trước.
             */
            let productionDate = new Date(predictedEnd);
            let pivotPoint = new Date(predictedEnd);
            pivotPoint.setHours(h, m, 0, 0);
            // Nếu chưa chạm đến mốc timeStart => vẫn thuộc về chu kỳ sản xuất của ngày trước.
            if (predictedEnd < pivotPoint) {
                productionDate.setDate(productionDate.getDate() - 1);
            }
            currentDay = productionDate;
            currentDay.setHours(0, 0, 0, 0);
        }
        else {
            // Nếu qua mốc kết thúc ca -> Bắt đầu ngày mới
            if (currentTime >= endOfWork) {
                startOfWork.setDate(startOfWork.getDate() + 1);
                endOfWork.setDate(endOfWork.getDate() + 1);
                currentTime = new Date(startOfWork);
                // Tính lại breakTime cho mốc giờ bắt đầu ca mới
                let newTempEnd = new Date(currentTime);
                newTempEnd.setMinutes(newTempEnd.getMinutes() + productionMinutes);
                extraBreak = isDuringBreak(currentTime, newTempEnd);
                predictedEnd = new Date(currentTime);
                predictedEnd.setMinutes(predictedEnd.getMinutes() + productionMinutes + extraBreak);
            }
            hasOverFlow = predictedEnd > endOfWork;
            currentDay = new Date(predictedEnd);
            currentDay.setHours(0, 0, 0, 0);
        }
        //xử lý tràn giờ
        const result = await handleOverflow({
            hasOverFlow,
            predictedEnd,
            endOfWork,
            planningId,
            currentDay,
            timeStart,
            transaction,
        });
        await crud_helper_repository_1.CrudHelper.updateData({
            model: planningPaper_1.PlanningPaper,
            data: {
                dayStart: new Date(result.dayStart), // result.dayStart đã an toàn khỏi lỗi Timezone
                timeRunning: result.timeRunning,
                timeStart: timeStart,
                plannedDuration: productionMinutes,
                hasOverFlow,
            },
            options: { where: { planningId }, transaction },
        });
        return { result, nextTime: result.nextTime, nextDay: result.nextDay, ghepKho };
    }
    catch (error) {
        if (error instanceof appError_1.AppError)
            throw error;
        throw appError_1.AppError.ServerError(error);
    }
};
//==================== HỖ TRỢ ====================//
// Lấy ngày YYYY-MM-DD theo giờ Local (Việt Nam) để tránh lỗi UTC
const getLocalYYYYMMDD = (d) => {
    const pad = (n) => n.toString().padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const handleOverflow = async ({ hasOverFlow, predictedEnd, endOfWork, planningId, currentDay, timeStart, transaction, }) => {
    if (!hasOverFlow) {
        await crud_helper_repository_1.CrudHelper.deleteData({
            model: timeOverflowPlanning_1.timeOverflowPlanning,
            where: { planningId },
            transaction,
        });
        return {
            dayStart: getLocalYYYYMMDD(currentDay),
            timeRunning: formatTime(predictedEnd),
            nextTime: predictedEnd,
            nextDay: currentDay,
        };
    }
    const overflowMin = (predictedEnd.getTime() - endOfWork.getTime()) / 60000;
    // Tính ngày tràn (Cộng thêm 1 ngày)
    const overflowDay = new Date(currentDay);
    overflowDay.setDate(overflowDay.getDate() + 1);
    // Tạo startOverflow bám sát theo ngày tràn
    const [h, m] = timeStart.split(":").map(Number);
    const startOverflow = new Date(overflowDay);
    startOverflow.setHours(h, m, 0, 0);
    const overflowEnd = new Date(startOverflow);
    overflowEnd.setMinutes(overflowEnd.getMinutes() + overflowMin);
    await crud_helper_repository_1.CrudHelper.deleteData({
        model: timeOverflowPlanning_1.timeOverflowPlanning,
        where: { planningId },
        transaction,
    });
    await crud_helper_repository_1.CrudHelper.createData({
        model: timeOverflowPlanning_1.timeOverflowPlanning,
        data: {
            planningId,
            overflowDayStart: new Date(getLocalYYYYMMDD(overflowDay)),
            overflowTimeRunning: formatTime(overflowEnd),
        },
        transaction,
    });
    return {
        dayStart: getLocalYYYYMMDD(currentDay),
        timeRunning: formatTime(endOfWork), // Chốt ở cuối ca (ví dụ 18:00)
        nextTime: overflowEnd,
        nextDay: overflowDay, // Đẩy sang ngày mới
    };
};
const getSpeed = (flute, machine, info) => {
    const layer = parseInt(flute?.[0] ?? "0", 10);
    if ((0, labelFields_1.isTwoLayerMachine)(machine)) {
        if (!info.speed2Layer || info.speed2Layer <= 0) {
            throw appError_1.AppError.BadRequest(`Missing speed2Layer for ${machine}`, "INVALID_MACHINE_CONFIG");
        }
        return info.speed2Layer;
    }
    if ((0, labelFields_1.isRollPaperMachine)(machine)) {
        if (!info.paperRollSpeed || info.paperRollSpeed <= 0) {
            throw appError_1.AppError.BadRequest(`Missing paperRollSpeed for ${machine}`, "INVALID_MACHINE_CONFIG");
        }
        return info.paperRollSpeed;
    }
    const key = `speed${layer}Layer`;
    const speed = info[key];
    if (!speed || speed <= 0) {
        throw appError_1.AppError.BadRequest(`Không tìm thấy tốc độ cho flute=${flute}`, "INVALID_MACHINE_CONFIG");
    }
    return speed;
};
const isDuringBreak = (start, end) => {
    const breaks = [
        { start: "11:30", end: "12:00", duration: 30 },
        { start: "17:00", end: "17:30", duration: 30 },
        { start: "02:00", end: "02:45", duration: 45 },
    ];
    return breaks.reduce((total, b) => {
        const [sh, sm] = b.start.split(":").map(Number);
        const [eh, em] = b.end.split(":").map(Number);
        const s = new Date(start);
        s.setHours(sh, sm, 0, 0);
        const e = new Date(start);
        e.setHours(eh, em, 0, 0);
        if (e <= s)
            e.setDate(e.getDate() + 1);
        return end > s && start < e ? total + b.duration : total;
    }, 0);
};
const formatTime = (d) => {
    const pad = (n) => n.toString().padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
//# sourceMappingURL=timeRunningPaper.js.map