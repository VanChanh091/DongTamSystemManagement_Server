import { DataTypes, Model, Optional, Sequelize } from "sequelize";
import { EmployeeBasicInfo } from "./employeeBasicInfo";

export const EMPLOYEE_STATUS_VALUES = ["working", "on_leave", "resigned"] as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUS_VALUES)[number];

//định nghĩa trường trong bảng
interface EmployeeCompanyInfoAttributes {
  companyInfoId: number;
  employeeCode: string;
  joinDate: Date;
  department: string;
  position: string;
  emergencyPhone?: string | null;
  emergencyContact?: string | null;
  status: EmployeeStatus;
  createdAt?: Date;
  updatedAt?: Date;

  //FK
  employeeId: number;
}

//cho phép bỏ qua id khi tạo
export type EmployeeCompanyInfoCreationAttributes = Optional<
  EmployeeCompanyInfoAttributes,
  | "companyInfoId"
  | "employeeCode"
  | "emergencyPhone"
  | "emergencyContact"
  | "status"
  | "createdAt"
  | "updatedAt"
>;

//định nghĩa kiểu OOP
export class EmployeeCompanyInfo
  extends Model<EmployeeCompanyInfoAttributes, EmployeeCompanyInfoCreationAttributes>
  implements EmployeeCompanyInfoAttributes
{
  declare companyInfoId: number;
  declare employeeCode: string;
  declare joinDate: Date;
  declare department: string;
  declare position: string;
  declare emergencyPhone?: string | null;
  declare emergencyContact?: string | null;
  declare status: EmployeeStatus;

  //FK
  declare employeeId: number;
  declare basicInfo: EmployeeBasicInfo;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initEmployeeCompanyInfoModel(sequelize: Sequelize): typeof EmployeeCompanyInfo {
  EmployeeCompanyInfo.init(
    {
      companyInfoId: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      employeeCode: { type: DataTypes.STRING, allowNull: false },
      joinDate: { type: DataTypes.DATE, allowNull: false },
      department: { type: DataTypes.STRING, allowNull: false },
      position: { type: DataTypes.STRING, allowNull: false },
      emergencyPhone: { type: DataTypes.STRING },
      emergencyContact: { type: DataTypes.STRING },
      status: {
        type: DataTypes.ENUM(...EMPLOYEE_STATUS_VALUES),
        allowNull: false,
        defaultValue: "working",
      },

      //FK
      employeeId: { type: DataTypes.INTEGER, allowNull: false },
    },
    {
      sequelize,
      tableName: "employee_company_infos",
      timestamps: true,
      indexes: [
        { fields: ["employeeId"] },

        // find
        { fields: ["employeeCode"] },
      ],
    },
  );

  return EmployeeCompanyInfo;
}
