import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "../../components/Icon";
import { Empty, ErrorBox, Modal, Spinner, useToast } from "../../components/ui";
import { useMarkRead, useNotifications, usePush, type Notice } from "./hooks";

const same = (l: string) => l;

/** "vừa xong", "5 phút trước", "3 giờ trước", "2 ngày trước" */
function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (m < 1) return "vừa xong";
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} giờ trước`;
  return `${Math.round(h / 24)} ngày trước`;
}

/**
 * Nút chuông, số chưa đọc; bấm mở danh sách thông báo (tấm trượt trên điện thoại).
 * `map`: đổi đường dẫn của thông báo cho app đang dùng (app văn phòng /m mở tab của nó thay vì trang đầy đủ).
 * `row`: dạng một dòng trong menu bên (máy tính); mặc định là nút tròn trên thanh đầu trang nền tối.
 */
export function Bell({ map = same, row, className = "" }: { map?: (link: string, n?: Notice) => string; row?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const q = useNotifications();
  const n = q.data?.unread ?? 0;
  const badge = n > 0 && (
    <span className={`${row ? "ml-auto" : "absolute -top-0.5 -right-0.5"} min-w-4.5 rounded-full bg-brand-500 px-1 text-center text-[10px] leading-4.5 font-bold text-white tabular-nums`}>{n > 99 ? "99+" : n}</span>
  );
  const label = n ? `Thông báo, ${n} chưa đọc` : "Thông báo";
  return (
    <>
      {row ? (
        <button type="button" onClick={() => setOpen(true)} aria-label={label}
          className={`pressable flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm on-dark-muted hover:bg-white/10 hover:text-white ${className}`}>
          <Icon name="bell" />Thông báo{badge}
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} aria-label={label} className={`pressable relative rounded-xl p-2 text-white hover:bg-white/10 ${className}`}>
          <Icon name="bell" />{badge}
        </button>
      )}
      {open && <Panel map={map} onClose={() => setOpen(false)} />}
    </>
  );
}

function Panel({ map, onClose }: { map: (link: string, n?: Notice) => string; onClose: () => void }) {
  const q = useNotifications();
  const read = useMarkRead();
  const nav = useNavigate();
  const go = (x: Notice) => {
    if (!x.read) read.mutate([x.id]);
    onClose();
    if (x.link) nav(map(x.link, x));
  };
  const unread = q.data?.unread ?? 0;
  return (
    <Modal title="Thông báo" onClose={onClose}>
      <div className="space-y-3">
        <PushCard />
        {q.isPending ? <Spinner full /> : !q.data ? <ErrorBox error={q.error} /> : q.data.items.length === 0 ? (
          <Empty icon="bell">Chưa có thông báo nào. Khách giữ chỗ online, đổi chuyến, sự cố… sẽ hiện ở đây.</Empty>
        ) : (
          <>
            {unread > 0 && (
              <div className="flex items-center justify-between gap-2 px-1 text-sm">
                <span className="text-slate-600">{unread} chưa đọc</span>
                <button type="button" className="font-medium text-brand-700" disabled={read.isPending} onClick={() => read.mutate(undefined)}>Đánh dấu đã đọc hết</button>
              </div>
            )}
            <ul className="-mx-1 divide-y divide-slate-100">
              {q.data.items.map((x) => (
                <li key={x.id}>
                  <button type="button" onClick={() => go(x)} className="pressable flex w-full gap-3 rounded-xl px-1 py-3 text-left hover:bg-slate-50">
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${x.read ? "bg-transparent" : "bg-brand-500"}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm ${x.read ? "text-slate-700" : "font-semibold text-slate-900"}`}>{x.title}</span>
                      <span className="mt-0.5 block text-sm text-slate-600">{x.body}</span>
                      <span className="mt-1 block text-xs text-slate-400">{ago(x.at)}</span>
                    </span>
                    {x.link && <Icon name="right" className="mt-1 size-4 shrink-0 text-slate-400" />}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Bật / tắt thông báo đẩy trên máy này: nhận cả khi đã đóng app. */
function PushCard() {
  const p = usePush();
  const toast = useToast();
  if (!p.state || p.state === "unsupported" || p.state === "no-server") return null;
  const box = "flex items-start gap-3 rounded-2xl px-3 py-3 text-sm";
  if (p.state === "on") {
    return (
      <div className={`${box} bg-ok-50 text-ok-800`}>
        <Icon name="check" className="mt-0.5 size-5 shrink-0" />
        <span className="flex-1">Máy này đang nhận thông báo, cả khi đã đóng app.</span>
        <button type="button" className="shrink-0 font-medium underline" disabled={p.busy} onClick={() => p.disable().then(() => toast("Đã tắt thông báo trên máy này"))}>Tắt</button>
      </div>
    );
  }
  if (p.state === "ios-install") {
    return (
      <div className={`${box} bg-slate-100 text-slate-700`}>
        <Icon name="bell" className="mt-0.5 size-5 shrink-0" />
        <span>Muốn nhận thông báo khi đã đóng app trên iPhone: bấm nút <b>Chia sẻ</b> của Safari, chọn <b>Thêm vào MH chính</b>, rồi mở Tavo từ màn hình chính và bật ở đây.</span>
      </div>
    );
  }
  if (p.state === "denied") {
    return (
      <div className={`${box} bg-accent-50 text-accent-800`}>
        <Icon name="alert" className="mt-0.5 size-5 shrink-0" />
        <span>Máy này đã chặn thông báo của Tavo. Mở cài đặt trình duyệt (biểu tượng ổ khóa cạnh địa chỉ trang) để cho phép lại.</span>
      </div>
    );
  }
  return (
    <div className={`${box} brand-surface text-white`}>
      <Icon name="bell" className="mt-0.5 size-5 shrink-0 text-brand-400" />
      <span className="flex-1">Bật thông báo để nhận tin ngay cả khi đã đóng app: khách giữ chỗ, đổi chuyến, sự cố.</span>
      <button type="button" className="btn-primary shrink-0" disabled={p.busy}
        onClick={() => p.enable().then((s) => s === "on" && toast("Đã bật thông báo trên máy này")).catch((e: Error) => toast(e.message || "Không bật được thông báo", "error"))}>Bật</button>
    </div>
  );
}
