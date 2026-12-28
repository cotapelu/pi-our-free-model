#!/usr/bin/env node
/**
 * Standalone service entry point.
 *
 *   node dist/apps/standalone/main.js [--port N] [--data-dir DIR] [--no-refresh]
 *                                     [--lan|--no-lan] [--lan-port N] [--help]
 */

import fs from "node:fs";
import path from "node:path";
import { startStandalone } from "../../packages/standalone/service.js";

const usage = `Our Free Model Dịch vụ cục bộ độc lập
Cách dùng: node dist/apps/standalone/main.js [tùy chọn]

  --port <cổng>       Cổng lắng nghe, mặc định 18900 (tự chọn cổng khả dụng nếu xung đột)
  --data-dir <thư mục> Thư mục dữ liệu, mặc định OFM_HOME hoặc ~/.our-free-model
  --no-refresh        Bỏ qua khởi động và làm mới định kỳ; vẫn có thể làm mới thủ công
  --lan               Bật và lưu chuyển tiếp LAN (khóa riêng, trang quản trị chỉ cho localhost)
  --no-lan            Tắt và lưu chuyển tiếp LAN
  --lan-port <cổng>   Lưu cổng mong muốn cho LAN, mặc định 0; không tự mở chuyển tiếp
  --help              Hiển thị trợ giúp
`;

async function main() {
  const options: Record<string, unknown> = {};
  const args = process.argv.slice(2);

  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === "--help") {
      process.stdout.write(usage);
      return;
    }
    if (flag === "--no-refresh") {
      options.refresh = false;
      continue;
    }
    if (flag === "--lan") {
      options.lan = true;
      continue;
    }
    if (flag === "--no-lan") {
      options.lan = false;
      continue;
    }
    if (flag === "--port" && args[i + 1]) {
      options.port = Number(args[++i]);
      continue;
    }
    if (flag === "--data-dir" && args[i + 1]) {
      options.dataDir = args[++i];
      continue;
    }
    if (flag === "--lan-port" && args[i + 1]) {
      options.lanPort = Number(args[++i]);
      continue;
    }
    console.error(`Tham số không xác định: ${flag}`);
    process.exit(1);
  }

  try {
    const service = await startStandalone(options);
    // Read management key from settings.json to build a one-click login link
    let loginLink = service.managementUrl;
    try {
      const settings = JSON.parse(fs.readFileSync(path.join(service.dataDir, "settings.json"), "utf8"));
      if (settings.managementKey) {
        loginLink = `${service.managementUrl}?key=${settings.managementKey}`;
      }
    } catch {
      /* ignore: link will be shown without key */
    }
    console.log(`
🚀 Our Free Model Standalone started`);
    console.log(`   API:      ${service.url}`);
    console.log(`   Console:  ${service.managementUrl}`);
    console.log(`   Login:    ${loginLink}`);
    console.log(`   Data dir: ${service.dataDir}`);
    console.log(`   Key file: ${service.keyFile}`);
    console.log(`
Press Ctrl+C to stop
`);
    // Keep process alive
    await new Promise(() => {});
  } catch (err: any) {
    console.error("Khởi động thất bại:", err?.message ?? err);
    process.exit(1);
  }
}

main();
