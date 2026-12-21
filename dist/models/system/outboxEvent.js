"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OutboxEvent = void 0;
exports.initOutboxEventModel = initOutboxEventModel;
const sequelize_1 = require("sequelize");
class OutboxEvent extends sequelize_1.Model {
}
exports.OutboxEvent = OutboxEvent;
function initOutboxEventModel(sequelize) {
    OutboxEvent.init({
        eventId: {
            type: sequelize_1.DataTypes.BIGINT.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
        },
        eventType: {
            type: sequelize_1.DataTypes.STRING(50),
            allowNull: false,
        },
        payload: {
            type: sequelize_1.DataTypes.JSON,
            allowNull: false,
        },
        status: {
            type: sequelize_1.DataTypes.ENUM("PENDING", "PROCESSING", "DISPATCHED", "FAILED"),
            allowNull: false,
            defaultValue: "PENDING",
        },
        retryCount: {
            type: sequelize_1.DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
        },
        nextRetryAt: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: false,
            defaultValue: sequelize_1.DataTypes.NOW,
        },
        lockedUntil: {
            type: sequelize_1.DataTypes.DATE,
            allowNull: true,
        },
        lastError: {
            type: sequelize_1.DataTypes.TEXT,
            allowNull: true,
        },
    }, {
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
    });
    return OutboxEvent;
}
//# sourceMappingURL=outboxEvent.js.map