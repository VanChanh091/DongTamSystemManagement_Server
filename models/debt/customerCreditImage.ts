import { DataTypes, Model, Optional, Sequelize } from "sequelize";

interface CustomerCreditImageAttributes {
  imageId: number;
  imageUrl: string;
  publicId: string;

  // FK
  requestId: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type CustomerCreditImageCreationAttributes = Optional<
  CustomerCreditImageAttributes,
  "imageId" | "createdAt" | "updatedAt"
>;

export class CustomerCreditImage
  extends Model<CustomerCreditImageAttributes, CustomerCreditImageCreationAttributes>
  implements CustomerCreditImageAttributes
{
  declare imageId: number;
  declare imageUrl: string;
  declare publicId: string;

  // FK
  declare requestId: number;

  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initCustomerCreditImageModel(sequelize: Sequelize): typeof CustomerCreditImage {
  CustomerCreditImage.init(
    {
      imageId: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      imageUrl: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      publicId: {
        type: DataTypes.STRING,
        allowNull: false,
      },

      // FK
      requestId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
    },
    {
      sequelize,
      tableName: "customer_credit_images",
      timestamps: true,
      indexes: [{ fields: ["requestId"] }],
    },
  );

  return CustomerCreditImage;
}
