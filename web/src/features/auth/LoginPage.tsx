import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import { api, type Me } from "../../lib/api";
import { useMe } from "../../lib/session";
import { Logo } from "../../components/Shell";
import { Icon } from "../../components/Icon";
import { ErrorBox, Field } from "../../components/ui";

export function LoginPage() {
  const me = useMe();
  const qc = useQueryClient();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const m = useMutation({
    mutationFn: () => api.post<Me>("/auth/login", { phone, password }),
    onSuccess: (u) => qc.setQueryData(["me"], u),
  });
  if (me.data) return <Navigate to={me.data.staff ? "/" : "/driver"} replace />;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    m.mutate();
  };
  return (
    <div className="flex min-h-dvh bg-slate-50">
      {/* nửa trái: thương hiệu, chỉ hiện trên màn hình rộng */}
      <aside className="brand-surface relative hidden flex-1 flex-col justify-between overflow-hidden p-12 lg:flex">
        <div className="brand-glow -top-24 -left-24 size-96" aria-hidden />
        <div className="accent-glow right-0 bottom-0 size-80" aria-hidden />
        <div className="relative animate-fade-up"><Logo light /></div>
        <div className="relative max-w-md">
          <h1 className="animate-fade-up text-4xl leading-tight font-bold tracking-tight [animation-delay:80ms]">Điều xe, bán vé, thu tiền.<br /><span className="text-brand-400">Gọn trong một nơi.</span></h1>
          <p className="mt-4 animate-fade-up on-dark-muted [animation-delay:160ms]">Cho nhà xe khách tuyến cố định: lịch chạy, sơ đồ ghế, app tài xế, lãi lỗ từng chuyến.</p>
        </div>
        <div className="relative animate-fade-up [animation-delay:240ms]" aria-hidden>
          <Icon name="bus" className="mb-2 size-12 animate-float text-brand-400" />
          <div className="road opacity-70" />
        </div>
      </aside>

      <div className="relative flex flex-1 items-start justify-center overflow-hidden px-4 py-10 lg:items-center">
        <div className="brand-surface absolute inset-x-0 top-0 h-72 overflow-hidden lg:hidden">
          <div className="brand-glow -top-16 -right-10 size-56" aria-hidden />
          <div className="relative flex h-full flex-col px-6 pt-10">
            <div className="animate-fade-up"><Logo light /></div>
            <p className="mt-5 animate-fade-up text-2xl leading-snug font-bold tracking-tight [animation-delay:80ms]">Điều xe, bán vé, thu tiền.<br /><span className="text-brand-400">Gọn trong một nơi.</span></p>
          </div>
        </div>
        <form onSubmit={submit} className="card relative mt-52 w-full max-w-sm animate-scale-in space-y-4 p-6 shadow-lift sm:p-8 lg:mt-0">
          <div className="hidden lg:block"><Logo /></div>
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900">Đăng nhập</h2>
            <p className="mt-1 text-sm text-slate-500">Dùng số điện thoại nhà xe đã cấp cho bạn.</p>
          </div>
          <Field label="Số điện thoại"><input className="input" inputMode="tel" autoComplete="username" value={phone} onChange={(e) => setPhone(e.target.value)} required /></Field>
          <Field label="Mật khẩu"><input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
          {m.error && <div className="animate-fade-up"><ErrorBox error={m.error} /></div>}
          <button className="btn-primary w-full py-2.5" disabled={m.isPending}>
            {m.isPending ? <><span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />Đang đăng nhập…</> : "Đăng nhập"}
          </button>
          <p className="text-xs text-slate-500">Quên mật khẩu: nhờ chủ nhà xe đặt lại ở mục Nhân viên.</p>
        </form>
      </div>
    </div>
  );
}
