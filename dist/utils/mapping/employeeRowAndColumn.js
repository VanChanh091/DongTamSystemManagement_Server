"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mappingEmployeeRow = exports.employeeColumns = void 0;
const dayjs_config_1 = require("../../assets/configs/dayjs/dayjs.config");
exports.employeeColumns = [
    { header: "STT", key: "index" },
    { header: "Mã Nhân Viên", key: "employeeCode" },
    { header: "Tên Nhân Viên", key: "fullName" },
    { header: "Ngày Vào Làm", key: "joinDate", style: { numFmt: "dd/mm/yyyy" } },
    { header: "Bộ Phận", key: "department" },
    { header: "Chức Vụ", key: "position" },
    { header: "Giới Tính", key: "gender" },
    { header: "Ngày Sinh", key: "birthday", style: { numFmt: "dd/mm/yyyy" } },
    { header: "Nơi Sinh", key: "birthPlace" },
    { header: "Nguyên Quán", key: "homeTown" },
    { header: "Số CCCD", key: "citizenId" },
    { header: "Ngày Cấp", key: "citizenIssuedDate", style: { numFmt: "dd/mm/yyyy" } },
    { header: "Nơi Cấp", key: "citizenIssuedPlace" },
    { header: "ĐC Thường Trú", key: "permanentAddress" },
    { header: "ĐC Tạm Trú", key: "temporaryAddress" },
    { header: "Dân Tộc", key: "ethnicity" },
    { header: "Trình Độ Văn Hóa", key: "educationLevel" },
    { header: "Hệ Đào Tạo", key: "educationSystem" },
    { header: "Ngành Học", key: "major" },
    { header: "Số Điện Thoại", key: "phoneNumber" },
    { header: "SDT (Khẩn Cấp)", key: "emergencyPhone" },
    { header: "Tình Trạng", key: "status" },
];
const formatEmployeeStatus = (status) => {
    switch (status) {
        case "working":
            return "Đang làm việc";
        case "on_leave":
            return "Tạm nghỉ";
        case "resigned":
            return "Nghỉ việc";
        default:
            return status ?? "";
    }
};
const mappingEmployeeRow = (item, index) => {
    const companyInfo = item.companyInfo;
    return {
        index: index + 1,
        employeeCode: companyInfo.employeeCode,
        fullName: item.fullName,
        joinDate: companyInfo.joinDate ? dayjs_config_1.dayjsUtc.tz(companyInfo.joinDate, dayjs_config_1.VN_TZ).format("DD/MM/YYYY") : "",
        department: companyInfo.department,
        position: companyInfo.position,
        gender: item.gender,
        birthday: item.birthday ? dayjs_config_1.dayjsUtc.tz(item.birthday, dayjs_config_1.VN_TZ).format("DD/MM/YYYY") : "",
        birthPlace: item.birthPlace,
        homeTown: item.homeTown,
        citizenId: item.citizenId,
        citizenIssuedDate: item.citizenIssuedDate
            ? dayjs_config_1.dayjsUtc.tz(item.citizenIssuedDate, dayjs_config_1.VN_TZ).format("DD/MM/YYYY")
            : "",
        citizenIssuedPlace: item.citizenIssuedPlace,
        permanentAddress: item.permanentAddress,
        temporaryAddress: item.temporaryAddress,
        ethnicity: item.ethnicity,
        educationLevel: item.educationLevel,
        educationSystem: item.educationSystem,
        major: item.major,
        phoneNumber: item.phoneNumber,
        emergencyPhone: companyInfo.emergencyPhone,
        status: formatEmployeeStatus(companyInfo.status),
    };
};
exports.mappingEmployeeRow = mappingEmployeeRow;
//# sourceMappingURL=employeeRowAndColumn.js.map