require("dotenv").config();

module.exports = {
  apps: [
    {
      name: "dongtam-api",
      script: "dist/index.js",
      exec_mode: "cluster", // cluster mode để cân bằng tải
      // cwd: "D:/App/DongTamSystemManagement_Server",
      cwd: "I:/ServerApp/DongTamSystemManagement_Server",
      autorestart: true,
      watch: false,
      merge_logs: true,
      max_memory_restart: "600M",
      // instances: "max", // chạy với số core CPU được cấp
      instances: 4,

      // dùng cho socket adapter, để các instance socket có thể giao tiếp với nhau
      kill_timeout: 8000, // Chờ 8s cho HTTP, Socket.IO, BullMQ, Redis và MySQL đóng gọn khi pm2 reload
      listen_timeout: 5000,
      shutdown_with_message: true, // Bắt buộc trên Windows để PM2 gửi IPC 'shutdown' kích hoạt Graceful Shutdown

      // Log files (PM2 sẽ lưu trong C:\\Users\userName\.pm2\logs\)
      error_file: "./logs/err/dongtam-api-error.log",
      out_file: "./logs/out/dongtam-api-out.log",
      log_date_format: "YYYY-MM-DD HH:mm:ss",
    },
  ],

  pm2: {
    logrotate: {
      max_size: "15M",
      retain: 15,
      compress: true,
      dateFormat: "YYYY-MM-DD_HH-mm-ss",
      workerInterval: 300,
      rotateInterval: "0 0 * * *",
      rotateModule: true,
    },
  },

  // pm2 link 8kuqyuz73f2rpgv oedvy3xrrrvqf4d
};
