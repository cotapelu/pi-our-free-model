#!/usr/bin/env node
/**
 * The standalone service's command line.
 *
 *   node packages/standalone/cli.js [--port N] [--data-dir DIR] [--no-refresh]
 *                                     [--lan|--no-lan] [--lan-port N] [--help]
 *
 * The management URL printed at start carries the one-time bootstrap fragment:
 * it is the only moment a browser can open a privileged session without the
 * stored token, and it expires in ten minutes. The API key is never printed —
 * it lives in `settings.json`, and the console reads it from there.
 *
 * Ported from dsh's `packages/standalone/cli.mjs`.
 *
 * @module pi-extension/packages/standalone/cli.js
 */

import path from "node:path";
import { startStandalone } from "./service.js";

const usage = `Our Free Model Dịch vụ cục bộ độc lập
Cách dùng: node packages/standalone/cli.js [tùy chọn]

  --port <cổng>       Cổng lắng nghe, mặc định 18900 (tự chọn cổng khả dụng nếu xung đột)
  --data-dir <thư mục> Thư mục dữ liệu, mặc định OFM_HOME hoặc ~/.our-free-model
  --no-refresh        Bỏ qua khởi động và làm mới định kỳ; vẫn có thể làm mới thủ công
  --probe             Đã ngừng (giữ tương thích): tự động thăm dò không gửi yêu cầu nào
  --lan               Bật và lưu chuyển tiếp LAN (khóa riêng, trang quản trị chỉ cho localhost)
  --no-lan            Tắt và lưu chuyển tiếp LAN
  --lan-port <cổng>   Lưu cổng mong muốn cho LAN, mặc định 0; không tự mở chuyển tiếp
  --help              Hiển thị trợ giúp
`;

async function main() {
  const options: Record<string, unknown> = {};
  for (let index = 2; index < process.argv.length; index++) {
    const flag = process.argv[index];
    if (flag === "--help") {
      process.stdout.write(usage);
      return;
    }
    if (flag === "--no-refresh") {
      options.refresh = false;
      continue;
    }
    if (flag === "--probe") {
      options.probe = true;
      continue;
    }
    if (flag === "--lan" || flag === "--no-lan") {
      options.lanEnabled = flag === "--lan";
      continue;
    }
    if (
      !["--port", "--data-dir", "--lan-port"].includes(flag) ||
      !process.argv[index + 1] ||
      process.argv[index + 1].startsWith("--")
    ) {
      throw new Error(`Tùy chọn không xác định hoặc thiếu tham số: ${flag}`);
    }
    const value = process.argv[++index];
    if (flag === "--port" || flag === "--lan-port") {
      if (!/^\d+$/.test(value) || Number(value) > 65535)
        throw new Error("Cổng phải là số nguyên từ 0 đến 65535");
      options[flag === "--port" ? "port" : "lanPort"] = Number(value);
    } else options.dataDir = path.resolve(value);
  }
  const service = await startStandalone(options as never);
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    void service.close().catch((error) => {
      process.stderr.write(`Dừng thất bại: ${error.message}\n`);
      process.exitCode = 1;
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  process.stdout.write(
    `${service.product} ${service.version}\nTrang quản trị (đăng nhập một lần trong 10 phút): ${service.managementUrl}\nAPI: ${service.url}/v1\nAPI Key lưu tại: ${service.keyFile}\n`,
  );
  if (service.lan.running) {
    process.stdout.write(
      `LAN API: ${service.lan.baseUrls.join(", ") || `cổng ${service.lan.port}`}\nLAN Key: xem tại giao diện quản trị máy cục bộ (riêng biệt với API Key máy cục bộ)\n`,
    );
  } else if (service.lan.error) process.stderr.write(`${service.lan.error}\n`);
}

void main().catch((error) => {
  process.stderr.write(
    `Khởi động thất bại: ${error.code === "EEXIST" ? "Thư mục dữ liệu đã có dịch vụ chạy, hoặc không xác định được quyền sở hữu service.lock; hãy thoát dịch vụ hiện có trước. Windows và Linux sẽ tự động giải phóng khóa cũ của tiến trình đã thoát." : error.message}\n`,
  );
  process.exitCode = 1;
});
