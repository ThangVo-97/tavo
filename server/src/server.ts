import "dotenv/config";
import { createApp } from "./app.js";
import { remindExpiring } from "./services/notify.service.js";

const port = Number(process.env.PORT ?? 4100);
createApp().listen(port, () => console.log(`Tavo API: http://localhost:${port}`));

// nhắc giấy tờ xe, bằng lái sắp hết hạn: lúc khởi động rồi mỗi 6 tiếng (mỗi mốc chỉ báo một lần)
const remind = () => remindExpiring().catch((e) => console.error("remindExpiring", e));
setTimeout(remind, 10_000);
setInterval(remind, 6 * 3600_000);
