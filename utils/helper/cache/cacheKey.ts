export const CacheKey = {
  order: {
    pendingReject: (role: string, ownOnly: string) =>
      `orders:${role}:ownOnly:${ownOnly}:pending_reject`,
    accept: (role: string, ownOnly: string) => `orders:${role}:ownOnly:${ownOnly}:accept`,
    paperCodes: "orders:paperCodes",
    lastUpdatedPending: "order:pending_reject:lastUpdated",
    lastUpdatedAccept: "order:accept:lastUpdated",
    lastUpdatedPaperCodes: "order:paperCodes:lastUpdated",
  },

  customer: {
    all: "customers:all",
    page: (page: number) => `customers:page:${page}`,
    lastUpdated: "customer:lastUpdated",
  },

  product: {
    all: "products:all",
    page: (page: number) => `products:page:${page}`,
    lastUpdated: "product:lastUpdated",
  },

  employee: {
    all: "employees:all",
    page: (page: number) => `employees:page:${page}`,
    lastUpdated: "employee:lastUpdated",
  },

  planning: {
    order: {
      all: "orders:status:accept",
      lastUpdated: "orders:accept:lastUpdated",
    },
    paper: {
      machine: (machine: string) => `planningPaper:machine:${machine}`,
      lastUpdated: "planningPaper:lastUpdated",
    },
    box: {
      machine: (machine: string) => `planningBox:machine:${machine}`,
      lastUpdated: "planningBox:lastUpdated",
    },
    stop: {
      page: (page: number) => `planningPaper:stop:page:${page}`,
      lastUpdated: "planningStop:lastUpdated",
    },
    paperRequirement: {
      machine: (machine: string) => `paperRequirement:machine:${machine}`,
      lastUpdated: "paperRequirement:lastUpdated",
    },
  },

  manufacture: {
    paper: {
      machine: (machine: string) => `manufacturePaper:machine:${machine}`,
      lastUpdated: "manufacturePaper:lastUpdated",
    },
    box: {
      machine: (machine: string) => `manufactureBox:machine:${machine}`,
      lastUpdated: "manufactureBoxs:lastUpdated",
    },
  },

  waitingCheck: {
    paper: { all: "waitingCheck:Paper:all", lastUpdated: "checkPaper:lastUpdated" },
    box: { all: "waitingCheck:Box:all", lastUpdated: "checkBox:lastUpdated" },
  },

  warehouse: {
    inbound: {
      page: (page: number) => `inboundHistory:page:${page}`,
      lastUpdated: "inbound:lastUpdated",
    },
    outbound: {
      page: (page: number) => `outboundHistory:page:${page}`,
      lastUpdated: "outbound:lastUpdated",
    },
    inventory_gt: {
      page: (page: number) => `inventory:gt:page:${page}`,
      lastUpdated: "inventories:gt:lastUpdated",
    },
    inventory_lt: {
      page: (page: number) => `inventory:lt:page:${page}`,
      lastUpdated: "inventories:lt:lastUpdated",
    },
    inventory_wip: {
      page: (page: number) => `inventory:wip:page:${page}`,
      lastUpdated: "inventories:wip:lastUpdated",
    },
  },

  delivery: {
    estimate: {
      page: (page: number) => `estimate:page:${page}`,
      lastUpdated: "estimateOrder:lastUpdated",
    },
    schedule: {
      date: (date: Date) => `schedule:date:${date.toISOString()}`,
      lastUpdated: "scheduleOrder:lastUpdated",
    },
  },

  report: {
    paper: {
      all: (machine: string, page: number) => `reportPaper:planning:${machine}:${page}`,
      lastUpdated: "report:paper:lastUpdated",
    },
    box: {
      all: (machine: string, page: number) => `reportBox:planning:${machine}:${page}`,
      lastUpdated: "report:box:lastUpdated",
    },
    scrap: {
      all: (machine: string, status: string, page: number) =>
        `reportScrap:${machine}:${status}:${page}`,
      lastUpdated: "scrap:report:lastUpdated",
    },
  },

  synthetic: {
    planning: {
      all: (status: string, page: number) => `syntheticPlanning:${status}:${page}`,
      lastUpdated: "synthetic:planning:lastUpdated", //planning paper
    },
    order: {
      all: (status: string, page: number, userId?: number) =>
        `syntheticOrder:${status}:userId:${userId ?? "all"}:page:${page}`,
      lastUpdated: "synthetic:order:lastUpdated",
    },
    reports: {
      //revenue
      revenue_daily: (year: number, month: number, key: number | string | null) =>
        `report:revenue_daily:${year}-${month}:${key}`,
      revenue_monthly: (year: number, month: number, key: number | string | null) =>
        `report:v3:revenue_monthly:${year}-${month}:${key}`,
      revenue_yearly: (fromYear: number, toYear: number, key: number | string | null) =>
        `report:revenue_yearly:${fromYear}-${toYear}:${key}`,

      //error production
      error_monthly: (year: number, month: number, type: string) =>
        `report:error_monthly:${year}-${month}_type:${type}`,
      error_yearly: (year: number, type: string) => `report:error_yearly:${year}_type:${type}`,

      //production report
      report_production: (startDate: string, endDate: string) =>
        `report:v2:production:${startDate}-${endDate}`,
      report_production_compare: (
        year: number,
        target: string,
        filterKey?: string | number | null,
      ) => `report:v3:prod_compare:${year}:${target}:${filterKey || "all"}`,
      prod_entity: (year: number, target: string) => `report:pe:${year}:${target}`,
    },
    actionPlan: {
      yearly: (year: number) => `actionPlan:yearly:${year}`,
    },
  },

  qcInspection: {
    paper: {
      page: (machine: string, page: number) => `inspection:paper:${machine}:${page}`,
      lastUpdated: "qcInspectionPaper:lastUpdated",
    },
    box: {
      page: (machine: string, page: number) => `inspection:box:${machine}:${page}`,
      lastUpdated: "qcInspectionBox:lastUpdated",
    },
  },

  debt: {
    debtDeduction: {
      page: (page: number) => `debt:deduction:page:${page}`,
      lastUpdated: "debtDeduction:lastUpdated",
    },
  },
};
