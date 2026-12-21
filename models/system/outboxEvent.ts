import { DataTypes, Model, Optional, Sequelize } from "sequelize";

export type OutboxStatus = "PENDING" | "PROCESSING" | "DISPATCHED" | "FAILED";

export interface OutboxEventAttributes {
  eventId: number;
  eventType: string;
  payload: Record<string, any>;
  status: OutboxStatus;
  retryCount: number;
  nextRetryAt: Date;
  lockedUntil?: Date | null;
  lastError?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type OutboxEventCreationAttributes = Optional<
  OutboxEventAttributes,
  "eventId" | "status" | "retryCount" | "nextRetryAt" | "lockedUntil" | "lastError"
>;

export class OutboxEvent
  extends Model<OutboxEventAttributes, OutboxEventCreationAttributes>
  implements OutboxEventAttributes
{
  declare eventId: number;
  declare eventType: string;
  declare payload: Record<string, any>;
  declare status: OutboxStatus;
  declare retryCount: number;
  declare nextRetryAt: Date;
  declare lockedUntil?: Date | null;
  declare lastError?: string | null;
  declare readonly createdAt?: Date;
  declare readonly updatedAt?: Date;
}

export function initOutboxEventModel(sequelize: Sequelize): typeof OutboxEvent {
  OutboxEvent.init(
    {
      eventId: {
        type: DataTypes.BIGINT.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      eventType: {
        type: DataTypes.STRING(50),
        allowNull: false,
      },
      payload: {
        type: DataTypes.JSON,
        allowNull: false,
      },
      status: {
        type: DataTypes.ENUM("PENDING", "PROCESSING", "DISPATCHED", "FAILED"),
        allowNull: false,
        defaultValue: "PENDING",
      },
      retryCount: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      nextRetryAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      lockedUntil: {
        type: DataTypes.DATE,
        allowNull: true,
      },
      lastError: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
    },
    {
      sequelize,
      tableName: "outbox_events",
      timestamps: true,
      indexes: [
        {
          name: "idx_outbox_status_retry_id",
          fields: ["status", "nextRetryAt", "eventId"],
        },
        {
          name: "idx_outbox_status_locked",
          fields: ["status", "lockedUntil"],
        },
        {
          name: "idx_outbox_status_updated",
          fields: ["status", "updatedAt"],
        },
      ],
    },
  );

  return OutboxEvent;
}
