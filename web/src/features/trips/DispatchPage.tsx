import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { fmtDay, money, today } from "../../lib/format";
import { useCan } from "../../lib/session";
import { Icon } from "../../components/Icon";
import { DateNav, Empty, ErrorBox, PageTitle, Spinner, Stat } from "../../components/ui";
import { useBoard, useTicketAction, useTripStatus } from "./hooks";
import { STATUS_LABEL, STATUS_TONE, type Trip, type TripStatus } from "./types";
import { AssignModal, ExtraTripModal } from "./TripModals";

const NEXT: Partial<Record<TripStatus, { to: TripStatus; label: string }>> = {
  SCHEDULED: { to: "BOARDING", label: "Bắt đầu đón khách" },
  BOARDING: { to: "DEPARTED", label: "Xuất bến" },
  DEPARTED: { to: "ARRIVED", label: "Đã tới nơi" },
};

/** /dispatch: bảng điều xe của một ngày. Xếp xe, tài xế, phụ xe; theo dõi trạng thái; cảnh báo trùng giờ, giấy tờ hết hạn. */
export function DispatchPage() {
  const [params, setParams] = useSearchParams();
  const date = params.get("date") ?? today();
  const q = useBoard(date);
  const can = useCan();
  const [edit, setEdit] = useState<Trip | null>(null);
  const [extra, setExtra] = useState(false);
  const trips = q.data?.trips ?? [];
  const live = trips.filter((t) => t.status !== "CANCELLED");
  const warn = live.filter((t) => t.warnings.length).length;
  return (
    <div>
      <PageTitle title="Điều xe" sub={fmtDay(date)} actions={can("dispatch") && <button type="button" className="btn-primary" onClick={() => setExtra(true)}><Icon name="plus" />Chuyến tăng cường</button>} />
      <div className="mb-4"><DateNav value={date} onChange={(d) => setParams({ date: d }, { replace: true })} /></div>
      {q.isPending ? <Spinner full /> : !q.data ? <ErrorBox error={q.error} /> : trips.length === 0 ? (
        <Empty icon="board">Ngày này chưa có chuyến. Lịch chạy chỉ tạo chuyến từ hôm nay tới 60 ngày tới.</Empty>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Chuyến" value={live.length} hint={`${live.filter((t) => t.status === "DEPARTED").length} đang chạy · ${live.filter((t) => t.status === "ARRIVED").length} đã tới`} />
            <Stat label="Ghế đã bán" value={`${live.reduce((s, t) => s + t.seats.sold, 0)}/${live.reduce((s, t) => s + t.seats.total, 0)}`} />
            <Stat label="Đã thu" value={money(live.reduce((s, t) => s + t.revenue, 0))} />
            <Stat label="Cần xử lý" value={warn} tone={warn ? "warn" : "ok"} hint={warn ? "chuyến có cảnh báo" : "không có cảnh báo"} />
          </div>
          <ul className="space-y-2">
            {trips.map((t) => <TripRow key={t.id} t={t} canEdit={can("dispatch")} onEdit={() => setEdit(t)} />)}
          </ul>
        </>
      )}
      {edit && <AssignModal trip={edit} onClose={() => setEdit(null)} />}
      {extra && <ExtraTripModal date={date} onClose={() => setExtra(false)} />}
    </div>
  );
}

function TripRow({ t, canEdit, onEdit }: { t: Trip; canEdit: boolean; onEdit: () => void }) {
  const status = useTripStatus();
  const next = NEXT[t.status];
  const driver = t.crew.filter((c) => c.role === "DRIVER");
  const helper = t.crew.filter((c) => c.role === "ASSISTANT");
  const cancelled = t.status === "CANCELLED";
  const restore = useTicketAction(() => api.post(`/admin/trips/${t.id}/status`, { status: "SCHEDULED" }), "Đã mở lại chuyến");
  return (
    <li className={`card p-3 sm:p-4 ${cancelled ? "opacity-60" : ""} ${t.warnings.length && !cancelled ? "border-accent-400" : ""}`}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="w-16 shrink-0">
          <div className="text-lg font-semibold tabular-nums text-slate-900">{t.departTime}</div>
          <div className="text-xs text-slate-500">tới {t.arriveTime}{t.arriveAt.slice(0, 10) !== t.departAt.slice(0, 10) || t.arriveTime < t.departTime ? " hôm sau" : ""}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-900">{t.route.name}</span>
            <span className={`badge ${STATUS_TONE[t.status]}`}>{STATUS_LABEL[t.status]}</span>
            {!t.scheduled && <span className="badge bg-accent-100 text-accent-800">Tăng cường</span>}
          </div>
          <div className="mt-1 grid gap-x-4 gap-y-0.5 text-sm text-slate-600 sm:grid-cols-3">
            <span><Icon name="bus" className="mr-1 inline size-4 text-slate-400" />{t.vehicle?.plate ?? <i className="not-italic text-red-600">Chưa xếp xe</i>}</span>
            <span><Icon name="users" className="mr-1 inline size-4 text-slate-400" />{driver.map((c) => c.name).join(", ") || <i className="not-italic text-red-600">Chưa có tài xế</i>}{helper.length > 0 && ` · phụ: ${helper.map((c) => c.name).join(", ")}`}</span>
            <span><Icon name="seat" className="mr-1 inline size-4 text-slate-400" />{t.seats.sold}/{t.seats.total} ghế{t.status === "BOARDING" || t.status === "DEPARTED" ? ` · ${t.seats.boarded} đã lên` : ""}{t.parcels.count > 0 && <> · <a className="text-brand-700 hover:underline" href={`/parcels?date=${t.date}`}>{t.parcels.count} đơn hàng</a></>}</span>
          </div>
          {t.note && <div className="mt-1 text-sm text-slate-500">Ghi chú: {t.note}</div>}
          {t.warnings.length > 0 && !cancelled && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {t.warnings.map((w) => <li key={w} className="badge bg-accent-100 text-accent-800"><Icon name="alert" className="mr-1 size-3.5" />{w}</li>)}
            </ul>
          )}
        </div>
        {canEdit && (
          <div className="flex w-full flex-wrap gap-2 xl:w-auto">
            {cancelled ? <button type="button" className="btn-ghost" onClick={() => restore.mutate(undefined)}>Mở lại chuyến</button> : (
              <>
                {next && <button type="button" className="btn-soft" disabled={status.isPending} onClick={() => status.mutate({ id: t.id, status: next.to })}>{next.label}</button>}
                {t.status !== "ARRIVED" && <button type="button" className="btn-ghost" onClick={onEdit}>Xếp xe, tài xế</button>}
              </>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
