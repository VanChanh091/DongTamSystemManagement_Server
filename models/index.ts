import { sequelize } from "../assets/configs/connect/database.connect";
import { initCriteriaBoxCheckModel } from "./admin/criteriaCheck/criteriaBoxCheck";
import { initCriteriaPaperCheckModel } from "./admin/criteriaCheck/criteriaPaperCheck";
import { initFluteRatioCoefficientModel } from "./admin/fluteRatio";
import { initDeliveryLeadTimeModel } from "./admin/deliveryLeadTime";
import { initMachineBoxModel } from "./admin/machine/machineBox";
import { initMachinePaperModel } from "./admin/machine/machinePaper";
import { initPaperBasisWeightsModel } from "./admin/paperClassifications/paperBasisWeights";
import { initPaperClassificationsModel } from "./admin/paperClassifications/paperClassifications";
import { initPaperTypesModel } from "./admin/paperClassifications/paperTypes";
import { initSupplierPaperCodesModel } from "./admin/paperClassifications/supplierPaperCodes";
import { initSuppliersModel } from "./admin/paperClassifications/suppliers";
import { initVehicleModel } from "./admin/vehicle";
import { initWasteNormBoxModel } from "./admin/waste/wasteNormBox";
import { initWasteNormPaperModel } from "./admin/waste/wasteNormPaper";
import { initWaveCrestCoefficientModel } from "./admin/waste/waveCrestCoefficient";
import { setupAssociations } from "./associations";
import { initCustomerModel } from "./customer/customer";
import { initCustomerPaymentModel } from "./customer/customerPayment";
import { initDeliveryItemModel } from "./delivery/deliveryItem";
import { initDeliveryPlanModel } from "./delivery/deliveryPlan";
import { initDeliveryRequestModel } from "./delivery/deliveryRequest";
import { initEmployeeBasicInfoModel } from "./employee/employeeBasicInfo";
import { initEmployeeCompanyInfoModel } from "./employee/employeeCompanyInfo";
import { initNotificationModel } from "./notification/notification";
import { initUserNotificationsModel } from "./notification/userNotifications";
import { initBoxModel } from "./order/box";
import { initOrderModel } from "./order/order";
import { initOrderApprovedModel } from "./order/orderApproved";
import { initOrderDeliveryConfirmationModel } from "./order/orderDeliveryConfirmation";
import { initOrderImageModel } from "./order/orderImage";
import { initPlanningBoxModel } from "./planning/planningBox";
import { initPlanningBoxTimeModel } from "./planning/planningBoxMachineTime";
import { initPlanningPaperModel } from "./planning/planningPaper";
import { initPaperRequirementLayersModel } from "./planning/requirement/paper_requirement_layers";
import { initPaperRequirementsModel } from "./planning/requirement/paperRequirements";
import { initTimeOverflowPlanningModel } from "./planning/timeOverflowPlanning";
import { initProductModel } from "./product/product";
import { initQcCriteriaModel } from "./qualityControl/qcCriteria";
import { initQcInspectionBoxModel } from "./qualityControl/inspection/qcInspectionBox";
import { initQcInspectionPaperModel } from "./qualityControl/inspection/qcInspectionPaper";
import { initQcSamepleResultModel } from "./qualityControl/qcSampleResult";
import { initQcSessionModel } from "./qualityControl/qcSession";
import { initDailyReportModel } from "./report/dailyReportPerformance";
import { initReportPlanningBoxModel } from "./report/reportPlanningBox";
import { initReportPlanningPaperModel } from "./report/reportPlanningPaper";
import { initScrapReportModel } from "./scrap/scrapReport";
import { initUserModel } from "./user/user";
import { initInboundHistoryModel } from "./warehouse/inboundHistory";
import { initInventoryModel } from "./warehouse/inventory/inventory";
import { initInventoryLogModel } from "./warehouse/inventory/inventoryLog";
import { initInventoryTransfersModel } from "./warehouse/inventory/inventoryTransfers";
import { initLiquidationInventoryModel } from "./warehouse/inventory/liquidationInventory";
import { initOutboundDetailModel } from "./warehouse/outbound/outboundDetail";
import { initOutboundHistoryModel } from "./warehouse/outbound/outboundHistory";
import { initPaymentAllocationModel } from "./warehouse/payment/paymentAllocation";
import { initQcShiftModel } from "./qualityControl/qcShift";
import { initInspectionRequestModel } from "./qualityControl/inspection/inspection_request";
import { initdebtDeductionRequestModel } from "./debt/debtDeductionRequest";
import { initCustomerCreditRequestModel } from "./debt/customerCreditRequest";
import { initCustomerCreditImageModel } from "./debt/customerCreditImage";
import { initInventoryWipSheetsModel } from "./warehouse/inventory/inventory_wip_sheets";
import { initActionPlanTargetModel } from "./admin/actionPlan/actionPlanTarget";
import { initActionPlanDebtSnapshotModel } from "./admin/actionPlan/actionPlanDebtSnapshot";
import { initCustomerSurplusModel } from "./customer/customerSurplus";
import { initOutboxEventModel } from "./system/outboxEvent";

//admin
const MachinePaper = initMachinePaperModel(sequelize);
const MachineBox = initMachineBoxModel(sequelize);
const WasteNormPaper = initWasteNormPaperModel(sequelize);
const WasteNormBox = initWasteNormBoxModel(sequelize);
const WaveCrestCoefficient = initWaveCrestCoefficientModel(sequelize);
const Vehicle = initVehicleModel(sequelize);
const FluteRatio = initFluteRatioCoefficientModel(sequelize);
const DeliveryLeadTime = initDeliveryLeadTimeModel(sequelize);

//admin criteria check
const CriteriaPaperCheck = initCriteriaPaperCheckModel(sequelize);
const CriteriaBoxCheck = initCriteriaBoxCheckModel(sequelize);

//admin paper classifications
const Suppliers = initSuppliersModel(sequelize);
const PaperTypes = initPaperTypesModel(sequelize);
const PaperBasisWeights = initPaperBasisWeightsModel(sequelize);
const SupplierPaperCodes = initSupplierPaperCodesModel(sequelize);
const PaperClassifications = initPaperClassificationsModel(sequelize);

//other
const User = initUserModel(sequelize);
const Product = initProductModel(sequelize);

//customer
const Customer = initCustomerModel(sequelize);
const CustomerPayment = initCustomerPaymentModel(sequelize);
const CustomerSurplus = initCustomerSurplusModel(sequelize);

//order
const Order = initOrderModel(sequelize);
const OrderImage = initOrderImageModel(sequelize);
const OrderApproved = initOrderApprovedModel(sequelize);
const OrderDeliveryConfirmation = initOrderDeliveryConfirmationModel(sequelize);
const Box = initBoxModel(sequelize);

//planning
const PlanningPaper = initPlanningPaperModel(sequelize);
const PlanningBox = initPlanningBoxModel(sequelize);
const timeOverflowPlanning = initTimeOverflowPlanningModel(sequelize);
const PlanningBoxTime = initPlanningBoxTimeModel(sequelize);

//paper requirement
const PaperRequirements = initPaperRequirementsModel(sequelize);
const PaperRequirementLayers = initPaperRequirementLayersModel(sequelize);

//report
const ReportPlanningPaper = initReportPlanningPaperModel(sequelize);
const ReportPlanningBox = initReportPlanningBoxModel(sequelize);
const DailyReportPerformance = initDailyReportModel(sequelize);

//scrap
const ScrapReport = initScrapReportModel(sequelize);

//employee
const EmployeeBasicInfo = initEmployeeBasicInfoModel(sequelize);
const EmployeeCompanyInfo = initEmployeeCompanyInfoModel(sequelize);

//QC
const QcSession = initQcSessionModel(sequelize);
const QcCriteria = initQcCriteriaModel(sequelize);
const QcSampleResult = initQcSamepleResultModel(sequelize);
const QcShift = initQcShiftModel(sequelize);
const InspectionRequest = initInspectionRequestModel(sequelize);

//QC Inspection
const QcInspectionPaper = initQcInspectionPaperModel(sequelize);
const QcInspectionBox = initQcInspectionBoxModel(sequelize);

//warehouse
const InboundHistory = initInboundHistoryModel(sequelize);
const OutboundHistory = initOutboundHistoryModel(sequelize);
const OutboundDetail = initOutboundDetailModel(sequelize);
const PaymentAllocation = initPaymentAllocationModel(sequelize);

//inventory
const Inventory = initInventoryModel(sequelize);
const InventoryLog = initInventoryLogModel(sequelize);
const InventoryTransfers = initInventoryTransfersModel(sequelize);
const InventoryWipSheets = initInventoryWipSheetsModel(sequelize);
const LiquidationInv = initLiquidationInventoryModel(sequelize);

//delivery
const DeliveryRequest = initDeliveryRequestModel(sequelize);
const DeliveryPlan = initDeliveryPlanModel(sequelize);
const DeliveryItem = initDeliveryItemModel(sequelize);

//notification
const NotificationModel = initNotificationModel(sequelize);
const UserNotifications = initUserNotificationsModel(sequelize);

//debt
const DebtDeductionRequest = initdebtDeductionRequestModel(sequelize);
const CustomerCreditRequest = initCustomerCreditRequestModel(sequelize);
const CustomerCreditImage = initCustomerCreditImageModel(sequelize);

//action plan
const ActionPlanTarget = initActionPlanTargetModel(sequelize);
const ActionPlanDebtSnapshot = initActionPlanDebtSnapshotModel(sequelize);

//system
const OutboxEvent = initOutboxEventModel(sequelize);

const models = {
  //admin
  MachinePaper,
  MachineBox,
  WasteNormPaper,
  WasteNormBox,
  WaveCrestCoefficient,
  Vehicle,
  FluteRatio,
  DeliveryLeadTime,

  //admin criteria check
  CriteriaPaperCheck,
  CriteriaBoxCheck,

  // admin paper classifications
  Suppliers,
  PaperTypes,
  PaperBasisWeights,
  SupplierPaperCodes,
  PaperClassifications,

  User,
  Product,

  //Customer
  Customer,
  CustomerPayment,

  //order
  Order,
  OrderApproved,
  OrderDeliveryConfirmation,
  Box,
  OrderImage,

  //planning
  PlanningPaper,
  PlanningBox,
  timeOverflowPlanning,
  PlanningBoxTime,

  //paper requirement
  PaperRequirements,
  PaperRequirementLayers,

  //report
  ReportPlanningPaper,
  ReportPlanningBox,
  DailyReportPerformance,

  //scrap
  ScrapReport,

  //employee
  EmployeeBasicInfo,
  EmployeeCompanyInfo,

  //QC
  QcCriteria,
  QcSession,
  QcSampleResult,
  QcShift,
  InspectionRequest,

  //QC Inspection
  QcInspectionPaper,
  QcInspectionBox,

  //warehouse
  InboundHistory,
  OutboundHistory,
  OutboundDetail,

  // Allocation
  PaymentAllocation,

  //inventory
  Inventory,
  InventoryTransfers,
  LiquidationInv,
  InventoryLog,
  InventoryWipSheets,

  //Delivery
  DeliveryRequest,
  DeliveryPlan,
  DeliveryItem,

  //notification
  NotificationModel,
  UserNotifications,

  //debt
  DebtDeductionRequest,
  CustomerCreditRequest,
  CustomerCreditImage,
  CustomerSurplus,

  //action plan
  ActionPlanTarget,
  ActionPlanDebtSnapshot,

  //system
  OutboxEvent,
};

// Setup relationships
setupAssociations(models);

export default models;
