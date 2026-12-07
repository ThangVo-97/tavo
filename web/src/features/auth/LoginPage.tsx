import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import { api, type Me } from "../../lib/api";
import { useMe } from "../../lib/session";
import { Logo } from "../../components/Shell";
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
    <div className="flex min-h-dvh items-center justify-center bg-brand-900 px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-6 shadow-xl">
        <Logo />
        <p className="text-sm text-slate-500">Đăng nhập bằng số điện thoại nhà xe đã cấp cho bạn.</p>
        <Field label="Số điện thoại"><input className="input" inputMode="tel" autoComplete="username" value={phone} onChange={(e) => setPhone(e.target.value)} required /></Field>
        <Field label="Mật khẩu"><input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
        {m.error && <ErrorBox error={m.error} />}
        <button className="btn-primary w-full" disabled={m.isPending}>{m.isPending ? "Đang đăng nhập…" : "Đăng nhập"}</button>
        <p className="text-xs text-slate-500">Quên mật khẩu: nhờ chủ nhà xe đặt lại ở mục Nhân viên.</p>
      </form>
    </div>
  );
}
