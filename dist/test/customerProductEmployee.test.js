"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const cloudinary_connect_1 = __importDefault(require("../assets/configs/connect/cloudinary.connect"));
const meilisearch_connect_1 = require("../assets/configs/connect/meilisearch.connect");
const redis_connect_1 = require("../assets/configs/connect/redis.connect");
const cacheManager_1 = require("../utils/helper/cache/cacheManager");
const order_1 = require("../models/order/order");
const customer_1 = require("../models/customer/customer");
const product_1 = require("../models/product/product");
const employeeBasicInfo_1 = require("../models/employee/employeeBasicInfo");
const employeeCompanyInfo_1 = require("../models/employee/employeeCompanyInfo");
const customerRepository_1 = require("../repository/customerRepository");
const debtRepository_1 = require("../repository/debt/debtRepository");
const productRepository_1 = require("../repository/productRepository");
const employeeRepository_1 = require("../repository/employeeRepository");
const meiliService_1 = require("../service/system/meiliService");
const converToWebp_1 = require("../utils/image/converToWebp");
const orderHelpers_1 = require("../utils/helper/modelHelper/order/orderHelpers");
const customerService_1 = require("../service/customerService");
const productService_1 = require("../service/productService");
const employeeService_1 = require("../service/employeeService");
const masterDictionaryService_1 = require("../service/admin/masterDictionaryService");
const masterDictionaryRegistry_1 = require("../utils/config/masterDictionaryRegistry");
const globals_1 = require("@jest/globals");
globals_1.jest.mock("../service/admin/masterDictionaryService", () => ({
    masterDictionaryService: {
        getItems: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../assets/configs/connect/redis.connect", () => ({
    __esModule: true,
    default: {},
    safeRedis: { get: globals_1.jest.fn(), set: globals_1.jest.fn(), del: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/meilisearch.connect", () => ({
    meiliClient: { index: globals_1.jest.fn() },
}));
globals_1.jest.mock("../assets/configs/connect/cloudinary.connect", () => ({
    __esModule: true,
    default: { uploader: { destroy: globals_1.jest.fn() } },
}));
globals_1.jest.mock("../utils/helper/transactionHelper", () => ({
    runInTransaction: globals_1.jest.fn(async (cb) => cb({ LOCK: { UPDATE: "UPDATE" } })),
}));
globals_1.jest.mock("../utils/helper/cache/cacheManager", () => ({
    CacheManager: { check: globals_1.jest.fn(), clear: globals_1.jest.fn() },
}));
globals_1.jest.mock("../service/system/meiliService", () => ({
    meiliService: { syncOrUpdateMeiliData: globals_1.jest.fn(), deleteMeiliData: globals_1.jest.fn() },
}));
globals_1.jest.mock("../utils/image/converToWebp", () => ({
    convertToWebp: globals_1.jest.fn(),
    uploadImageToCloudinary: globals_1.jest.fn(),
    getCloudinaryPublicId: globals_1.jest.fn(),
}));
globals_1.jest.mock("../utils/helper/export/excelExporter", () => ({ exportExcelStreamResponse: globals_1.jest.fn() }));
globals_1.jest.mock("../utils/helper/modelHelper/order/orderHelpers", () => ({
    createDataTable: globals_1.jest.fn(),
    updateChildTable: globals_1.jest.fn(),
}));
globals_1.jest.mock("../models/customer/customer", () => ({
    Customer: {
        findAndCountAll: globals_1.jest.fn(),
        findAll: globals_1.jest.fn(),
        max: globals_1.jest.fn(),
        create: globals_1.jest.fn(),
        findByPk: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../models/customer/customerPayment", () => ({ CustomerPayment: {} }));
globals_1.jest.mock("../models/product/product", () => ({
    Product: { findAndCountAll: globals_1.jest.fn(), count: globals_1.jest.fn(), findOne: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/order/order", () => ({ Order: { count: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/user/user", () => ({ User: { findAll: globals_1.jest.fn() } }));
globals_1.jest.mock("../models/employee/employeeBasicInfo", () => ({
    EmployeeBasicInfo: { findAndCountAll: globals_1.jest.fn(), findAll: globals_1.jest.fn() },
}));
globals_1.jest.mock("../models/employee/employeeCompanyInfo", () => ({
    EMPLOYEE_STATUS_VALUES: ["working", "on_leave", "resigned"],
    EmployeeCompanyInfo: { findOne: globals_1.jest.fn() },
}));
globals_1.jest.mock("../repository/customerRepository", () => ({
    customerRepository: {
        findAllCustomer: globals_1.jest.fn(),
        buildCustomersOptions: globals_1.jest.fn(() => ({})),
        findByIdOrMst: globals_1.jest.fn(),
        findCustomerByPk: globals_1.jest.fn(),
        syncCustomerForMeili: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/debt/debtRepository", () => ({
    debtRepository: {
        getCustomersCurrentDebt: globals_1.jest.fn(),
        getCustomersPendingOutboundDebt: globals_1.jest.fn(async () => new Map()),
        getCustomersOverdueSummary: globals_1.jest.fn(async () => new Map()),
    },
}));
globals_1.jest.mock("../repository/productRepository", () => ({
    productRepository: {
        findAllProduct: globals_1.jest.fn(),
        buildProductOptions: globals_1.jest.fn(() => ({})),
        createProduct: globals_1.jest.fn(),
        findProductByPk: globals_1.jest.fn(),
        updateProduct: globals_1.jest.fn(),
    },
}));
globals_1.jest.mock("../repository/employeeRepository", () => ({
    employeeRepository: {
        findAllEmployee: globals_1.jest.fn(),
        buildEmployeeOptions: globals_1.jest.fn(() => ({})),
        findEmployeeByPosition: globals_1.jest.fn(),
        createEmployee: globals_1.jest.fn(),
        findEmployeeByPk: globals_1.jest.fn(),
        updateEmployee: globals_1.jest.fn(),
        syncEmployeeForMeili: globals_1.jest.fn(),
    },
}));
(0, globals_1.describe)("customerService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(cacheManager_1.CacheManager.check).mockResolvedValue({ isChanged: false });
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValue(null);
        globals_1.jest.mocked(debtRepository_1.debtRepository.getCustomersCurrentDebt).mockResolvedValue(new Map());
        globals_1.jest.mocked(customerRepository_1.customerRepository.findByIdOrMst).mockResolvedValue([]);
        globals_1.jest.mocked(customer_1.Customer.max).mockResolvedValue(null);
        globals_1.jest.mocked(customer_1.Customer.create).mockResolvedValue({ customerId: "KH0001" });
    });
    (0, globals_1.it)("getAllCustomers trả cache khi hit và gắn debtCurrent khi đọc DB", async () => {
        globals_1.jest
            .mocked(redis_connect_1.safeRedis.get)
            .mockResolvedValueOnce(JSON.stringify({ data: [{ customerId: "KH1" }] }));
        (0, globals_1.expect)((await customerService_1.customerService.getAllCustomers({ page: 1, pageSize: 20 })).message).toContain("cache");
        const setDataValue = globals_1.jest.fn();
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValueOnce(null);
        globals_1.jest.mocked(customer_1.Customer.findAndCountAll).mockResolvedValue({
            rows: [{ customerId: "KH0001", payment: { setDataValue } }],
            count: 1,
        });
        globals_1.jest
            .mocked(debtRepository_1.debtRepository.getCustomersCurrentDebt)
            .mockResolvedValue(new Map([["KH0001", 2500000]]));
        const dbRes = await customerService_1.customerService.getAllCustomers({
            page: 1,
            pageSize: 20,
            noPaging: "false",
        });
        (0, globals_1.expect)(setDataValue).toHaveBeenCalledWith("debtCurrent", 2500000);
        (0, globals_1.expect)(dbRes.totalPages).toBe(1);
    });
    (0, globals_1.it)("getCustomerByFields chặn field sai 400 INVALID_FIELD và lọc createdAt đúng", async () => {
        await (0, globals_1.expect)(customerService_1.customerService.getCustomerByFields({
            field: "invalidField",
            keyword: "a",
            page: 1,
            pageSize: 10,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });
        const searchMock = globals_1.jest
            .fn()
            .mockResolvedValue({ hits: [], totalHits: 0, totalPages: 0, page: 1 });
        globals_1.jest.mocked(meilisearch_connect_1.meiliClient.index).mockReturnValue({ search: searchMock });
        await customerService_1.customerService.getCustomerByFields({
            field: "createdAt",
            keyword: "ignored",
            startDate: "2026-01-01",
            endDate: "2026-01-31",
            page: 1,
            pageSize: 10,
        });
        (0, globals_1.expect)(searchMock).toHaveBeenCalledWith("", globals_1.expect.objectContaining({ filter: globals_1.expect.any(String) }), globals_1.expect.objectContaining({ signal: globals_1.expect.anything() }));
    });
    (0, globals_1.it)("createCustomer chặn trùng prefix (409), MST (409), bỏ qua MST rỗng và sinh 0001", async () => {
        globals_1.jest
            .mocked(customerRepository_1.customerRepository.findByIdOrMst)
            .mockResolvedValueOnce([{ customerId: "ABC0001", mst: "999" }]);
        await (0, globals_1.expect)(customerService_1.customerService.createCustomer({ prefix: "abc", mst: "111", customerName: "A" })).rejects.toMatchObject({
            statusCode: 409,
            errorCode: "PREFIX_ALREADY_EXISTS",
        });
        globals_1.jest
            .mocked(customerRepository_1.customerRepository.findByIdOrMst)
            .mockResolvedValueOnce([{ customerId: "XYZ0001", mst: "0123456789" }]);
        await (0, globals_1.expect)(customerService_1.customerService.createCustomer({ prefix: "ABC", mst: "0123456789", customerName: "A" })).rejects.toMatchObject({ statusCode: 409, errorCode: "MST_ALREADY_EXISTS" });
        globals_1.jest
            .mocked(customerRepository_1.customerRepository.findByIdOrMst)
            .mockResolvedValueOnce([{ customerId: "XYZ0001", mst: "" }]);
        await customerService_1.customerService.createCustomer({ prefix: "NEW", mst: "   ", customerName: "KH Mới" });
        (0, globals_1.expect)(customer_1.Customer.create).toHaveBeenCalledWith(globals_1.expect.objectContaining({ customerId: "NEW0001" }), globals_1.expect.any(Object));
    });
    (0, globals_1.it)("deleteCustomer kiểm tra 404, 409 cho non-admin có đơn, và cho phép admin xóa", async () => {
        globals_1.jest.mocked(customer_1.Customer.findByPk).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(customerService_1.customerService.deleteCustomer("KH1", "sale")).rejects.toMatchObject({
            statusCode: 404,
            errorCode: "CUSTOMER_NOT_FOUND",
        });
        const destroyMock = globals_1.jest.fn(async () => undefined);
        globals_1.jest
            .mocked(customer_1.Customer.findByPk)
            .mockResolvedValue({ customerId: "KH1", destroy: destroyMock });
        globals_1.jest.mocked(order_1.Order.count).mockResolvedValue(3);
        await (0, globals_1.expect)(customerService_1.customerService.deleteCustomer("KH1", "sale")).rejects.toMatchObject({
            statusCode: 409,
            errorCode: "CUSTOMER_HAS_ORDERS",
        });
        await customerService_1.customerService.deleteCustomer("KH1", "admin");
        (0, globals_1.expect)(destroyMock).toHaveBeenCalled();
    });
});
(0, globals_1.describe)("productService & employeeService", () => {
    (0, globals_1.beforeEach)(() => {
        globals_1.jest.clearAllMocks();
        globals_1.jest.mocked(cacheManager_1.CacheManager.check).mockResolvedValue({ isChanged: false });
        globals_1.jest.mocked(redis_connect_1.safeRedis.get).mockResolvedValue(null);
        converToWebp_1.convertToWebp.mockResolvedValue(Buffer.from("webp"));
        converToWebp_1.uploadImageToCloudinary.mockResolvedValue({
            secure_url: "https://res.cloudinary.com/demo/image/upload/v1/products/SP0001.webp",
        });
    });
    (0, globals_1.it)("productService: chặn 400 INVALID_FIELD, 409 trùng prefix, 404/409 khi sửa/xóa & xóa Cloudinary", async () => {
        await (0, globals_1.expect)(productService_1.productService.getProductByField({ field: "bad", keyword: "x", page: 1, pageSize: 10 })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });
        globals_1.jest.mocked(product_1.Product.count).mockResolvedValueOnce(1);
        await (0, globals_1.expect)(productService_1.productService.createProduct({}, { prefix: "SP", product: { productName: "A" } })).rejects.toMatchObject({
            statusCode: 409,
            errorCode: "PREFIX_ALREADY_EXISTS",
        });
        globals_1.jest.mocked(product_1.Product.count).mockResolvedValue(0);
        globals_1.jest.mocked(product_1.Product.findOne).mockResolvedValueOnce(null);
        globals_1.jest
            .mocked(productRepository_1.productRepository.createProduct)
            .mockResolvedValueOnce({ productId: "ABCD123456-0001" });
        await productService_1.productService.createProduct({}, {
            prefix: "abcd123456",
            product: { productName: "SP đầu" },
        });
        (0, globals_1.expect)(product_1.Product.findOne).toHaveBeenCalledWith(globals_1.expect.objectContaining({ lock: "UPDATE" }));
        (0, globals_1.expect)(productRepository_1.productRepository.createProduct).toHaveBeenCalledWith(globals_1.expect.objectContaining({ productId: "ABCD123456-0001", productSeq: 1 }), globals_1.expect.any(Object));
        globals_1.jest.mocked(product_1.Product.findOne).mockResolvedValueOnce({ productSeq: 9 });
        globals_1.jest
            .mocked(productRepository_1.productRepository.createProduct)
            .mockResolvedValueOnce({ productId: "ABCD123459-0010" });
        await productService_1.productService.createProduct({}, {
            prefix: "ABCD123459",
            product: { productName: "SP thứ 10" },
        });
        (0, globals_1.expect)(productRepository_1.productRepository.createProduct).toHaveBeenCalledWith(globals_1.expect.objectContaining({ productId: "ABCD123459-0010", productSeq: 10 }), globals_1.expect.any(Object));
        globals_1.jest.mocked(product_1.Product.findOne).mockResolvedValueOnce({ productSeq: 9999 });
        await (0, globals_1.expect)(productService_1.productService.createProduct({}, {
            prefix: "ABCD123450",
            product: { productName: "Quá limit" },
        })).rejects.toMatchObject({
            statusCode: 409,
            errorCode: "PRODUCT_SEQ_LIMIT_EXCEEDED",
        });
        globals_1.jest.mocked(productRepository_1.productRepository.findProductByPk).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(productService_1.productService.updatedProduct({}, "SP99", {})).rejects.toMatchObject({
            statusCode: 404,
        });
        const destroyMock = globals_1.jest.fn(async () => undefined);
        globals_1.jest.mocked(productRepository_1.productRepository.findProductByPk).mockResolvedValue({
            productId: "SP1",
            productName: "Thùng 1",
            productImage: "https://res.cloudinary.com/demo/image/upload/products/SP1.webp",
            destroy: destroyMock,
        });
        globals_1.jest.mocked(order_1.Order.count).mockResolvedValueOnce(2);
        await (0, globals_1.expect)(productService_1.productService.deletedProduct("SP1", "user")).rejects.toMatchObject({
            statusCode: 409,
            errorCode: "PRODUCT_HAS_ORDERS",
        });
        globals_1.jest.mocked(order_1.Order.count).mockResolvedValueOnce(0);
        converToWebp_1.getCloudinaryPublicId.mockReturnValue("products/SP1");
        await productService_1.productService.deletedProduct("SP1", "user");
        (0, globals_1.expect)(cloudinary_connect_1.default.uploader.destroy).toHaveBeenCalledWith("products/SP1");
        (0, globals_1.expect)(meiliService_1.meiliService.deleteMeiliData).toHaveBeenCalled();
    });
    (0, globals_1.it)("employeeService: tìm kiếm giữ thứ tự Meili, tự tăng mã NV-009 -> NV-010, và 404 khi thiếu NV", async () => {
        await (0, globals_1.expect)(employeeService_1.employeeService.getEmployeesByField({
            field: "salary",
            keyword: "10",
            page: 1,
            pageSize: 10,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_FIELD" });
        globals_1.jest.mocked(meilisearch_connect_1.meiliClient.index).mockReturnValue({
            search: globals_1.jest.fn().mockResolvedValue({
                hits: [{ employeeId: 2 }, { employeeId: 1 }],
                totalHits: 2,
                totalPages: 1,
                page: 1,
            }),
        });
        globals_1.jest
            .mocked(employeeBasicInfo_1.EmployeeBasicInfo.findAll)
            .mockResolvedValue([{ employeeId: 1 }, { employeeId: 2 }]);
        const searchRes = await employeeService_1.employeeService.getEmployeesByField({
            field: "fullName",
            keyword: "An",
            page: 1,
            pageSize: 10,
        });
        (0, globals_1.expect)(searchRes.data.map((e) => e.employeeId)).toEqual([2, 1]);
        globals_1.jest
            .mocked(employeeCompanyInfo_1.EmployeeCompanyInfo.findOne)
            .mockResolvedValueOnce({ employeeCode: "NV-009" });
        globals_1.jest.mocked(employeeRepository_1.employeeRepository.createEmployee).mockResolvedValue({ employeeId: 10 });
        await employeeService_1.employeeService.createEmployee({ fullName: "An", companyInfo: { employeeCode: "nv" } });
        (0, globals_1.expect)(orderHelpers_1.createDataTable).toHaveBeenCalledWith(globals_1.expect.objectContaining({
            model: employeeCompanyInfo_1.EmployeeCompanyInfo,
            data: globals_1.expect.objectContaining({ employeeCode: "NV-010", status: "working" }),
        }));
        await (0, globals_1.expect)(employeeService_1.employeeService.getEmployeesByField({
            field: "status",
            keyword: "invalid_status",
            page: 1,
            pageSize: 10,
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_EMPLOYEE_STATUS" });
        globals_1.jest.mocked(employeeBasicInfo_1.EmployeeBasicInfo.findAndCountAll).mockResolvedValueOnce({
            rows: [{ employeeId: 5 }],
            count: 1,
        });
        const statusRes = await employeeService_1.employeeService.getEmployeesByField({
            field: "status",
            keyword: "on_leave",
            page: 1,
            pageSize: 10,
        });
        (0, globals_1.expect)(employeeRepository_1.employeeRepository.buildEmployeeOptions).toHaveBeenCalledWith(globals_1.expect.objectContaining({ companyWhere: { status: "on_leave" } }));
        (0, globals_1.expect)(statusRes.data).toHaveLength(1);
        await (0, globals_1.expect)(employeeService_1.employeeService.createEmployee({
            fullName: "An",
            companyInfo: { employeeCode: "nv", status: "unknown" },
        })).rejects.toMatchObject({ statusCode: 400, errorCode: "INVALID_EMPLOYEE_STATUS" });
        globals_1.jest.mocked(employeeRepository_1.employeeRepository.findEmployeeByPk).mockResolvedValueOnce(null);
        await (0, globals_1.expect)(employeeService_1.employeeService.deleteEmployee(99)).rejects.toMatchObject({
            statusCode: 404,
            errorCode: "EMPLOYEE_NOT_FOUND",
        });
    });
    (0, globals_1.it)("employeeService.getEmployeeByPosition: deduplicate cặp (position, department) khi có cờ isMachineLeader và fallback [] khi chưa cấu hình", async () => {
        globals_1.jest.mocked(masterDictionaryService_1.masterDictionaryService.getItems).mockResolvedValueOnce([
            {
                dictionaryId: 1,
                category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
                itemCode: "truong_may_song",
                itemName: "  Trưởng Máy Sóng ",
                scope: " Sản Xuất ",
                extraData: { isMachineLeader: true },
                isActive: true,
            },
            {
                dictionaryId: 2,
                category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
                itemCode: "truong_may_song_dup",
                itemName: "trưởng máy sóng",
                scope: "sản xuất",
                extraData: { isMachineLeader: true },
                isActive: true,
            },
            {
                dictionaryId: 3,
                category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
                itemCode: "nhan_vien",
                itemName: "Nhân viên",
                scope: "Sản Xuất",
                extraData: { isMachineLeader: false },
                isActive: true,
            },
        ]);
        globals_1.jest.mocked(employeeRepository_1.employeeRepository.findEmployeeByPosition).mockResolvedValueOnce([
            { employeeId: 7, fullName: "Nguyễn Văn A" },
        ]);
        const flaggedRes = await employeeService_1.employeeService.getEmployeeByPosition();
        (0, globals_1.expect)(masterDictionaryService_1.masterDictionaryService.getItems).toHaveBeenCalledWith({
            category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
        });
        (0, globals_1.expect)(employeeRepository_1.employeeRepository.findEmployeeByPosition).toHaveBeenCalledWith([
            { positionName: "trưởng máy sóng", department: "sản xuất" },
        ]);
        (0, globals_1.expect)(flaggedRes.data).toHaveLength(1);
        // Không có chức vụ nào đánh dấu isMachineLeader -> truyền [] để fallback LIKE '%trưởng máy%'
        globals_1.jest.mocked(masterDictionaryService_1.masterDictionaryService.getItems).mockResolvedValueOnce([
            {
                dictionaryId: 4,
                category: masterDictionaryRegistry_1.DICTIONARY_CATEGORIES.COMPANY_POSITION,
                itemCode: "nhan_vien",
                itemName: "Nhân viên",
                scope: "Sản Xuất",
                extraData: { isMachineLeader: false },
                isActive: true,
            },
        ]);
        globals_1.jest.mocked(employeeRepository_1.employeeRepository.findEmployeeByPosition).mockResolvedValueOnce([]);
        await employeeService_1.employeeService.getEmployeeByPosition();
        (0, globals_1.expect)(employeeRepository_1.employeeRepository.findEmployeeByPosition).toHaveBeenLastCalledWith([]);
    });
});
//# sourceMappingURL=customerProductEmployee.test.js.map