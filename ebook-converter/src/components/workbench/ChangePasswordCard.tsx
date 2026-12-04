'use client';

// src/components/workbench/ChangePasswordCard.tsx
//
// Operator self-service password change, rendered inside /admin/security.
// Before this card existed the API route /api/auth/change-password was live but
// had zero callers: the only way to rotate a password was to rewrite
// auth_users.password_hash by hand. This is the missing UI for that route.
//
// It deliberately performs no client-side hashing or token handling — the API
// requires an existing session cookie plus the current password, and enforces
// its own rate limit (5 failed attempts / 10 minutes / account).
import * as React from 'react';

type Status = { kind: 'idle' | 'busy' | 'ok' | 'error'; message?: string };

export function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [status, setStatus] = React.useState<Status>({ kind: 'idle' });

  const busy = status.kind === 'busy';

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (newPassword.length < 8) {
      setStatus({ kind: 'error', message: '新密码至少 8 位。' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setStatus({ kind: 'error', message: '两次输入的新密码不一致。' });
      return;
    }
    if (newPassword === currentPassword) {
      setStatus({ kind: 'error', message: '新密码不能与当前密码相同。' });
      return;
    }

    setStatus({ kind: 'busy' });
    try {
      const response = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };

      if (response.ok) {
        setStatus({ kind: 'ok', message: '密码已更新。下次登录请使用新密码。' });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        return;
      }
      if (response.status === 401) {
        setStatus({ kind: 'error', message: '当前密码不正确。连续 5 次失败会锁定 10 分钟。' });
        return;
      }
      if (response.status === 429) {
        setStatus({ kind: 'error', message: '尝试过于频繁，请 10 分钟后再试。' });
        return;
      }
      setStatus({ kind: 'error', message: data.error || `修改失败（HTTP ${response.status}）。` });
    } catch {
      setStatus({ kind: 'error', message: '网络错误，请重试。' });
    }
  }

  const inputClass =
    'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-white/15 dark:bg-white/[0.04] dark:text-gray-100 dark:focus:border-blue-400 dark:focus:ring-blue-500/20';

  return (
    <section className="mt-4 rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-[#12141a]">
      <header className="mb-3">
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">修改密码</h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          需要先验证当前密码。此端点仅接受 POST，直接在浏览器地址栏打开
          <code className="mx-1 rounded bg-gray-100 px-1 py-0.5 text-[11px] dark:bg-white/10">/api/auth/change-password</code>
          会得到 404，属预期行为。
        </p>
      </header>

      <form onSubmit={handleSubmit} className="grid max-w-md gap-3">
        <label className="grid gap-1">
          <span className="text-xs font-medium text-gray-700 dark:text-gray-300">当前密码</span>
          <input
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            disabled={busy}
            className={inputClass}
          />
        </label>

        <label className="grid gap-1">
          <span className="text-xs font-medium text-gray-700 dark:text-gray-300">新密码（至少 8 位）</span>
          <input
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            minLength={8}
            disabled={busy}
            className={inputClass}
          />
        </label>

        <label className="grid gap-1">
          <span className="text-xs font-medium text-gray-700 dark:text-gray-300">确认新密码</span>
          <input
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            minLength={8}
            disabled={busy}
            className={inputClass}
          />
        </label>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? '提交中…' : '更新密码'}
          </button>
          {status.kind === 'ok' && (
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{status.message}</p>
          )}
          {status.kind === 'error' && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{status.message}</p>
          )}
        </div>
      </form>
    </section>
  );
}
