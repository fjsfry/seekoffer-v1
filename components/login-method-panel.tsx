'use client';

import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Mail,
  ShieldCheck,
  X
} from 'lucide-react';
import {
  SEEKOFFER_SITE_URL,
  AUTH_ENABLE_GUEST,
  AUTH_ENABLE_PHONE
} from '@/lib/auth-config';
import {
  isEmailIdentifier,
  resendSignupConfirmationCode,
  sendEmailLoginCode,
  signInAsGuest,
  signInWithPasswordAccount,
  signUpWithPasswordAccount,
  verifyEmailLoginCode,
  verifySignupConfirmationCode
} from '@/lib/user-session';

type AuthView = 'password' | 'otp';
type PasswordMode = 'login' | 'register';
type AuthErrorField = 'account' | 'password' | 'passwordConfirm' | 'code' | 'form';

function friendlyAuthErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message.trim() : '';
  const containsChinese = /[\u3400-\u9fff]/.test(message);
  const containsTechnicalDetail = /(fetch|jwt|sql|status\s*code|networkerror|failed to fetch)/i.test(message);

  if (message && containsChinese && !containsTechnicalDetail) {
    return message;
  }

  return '当前登录暂时没有完成，请检查网络后重试。';
}

function looksLikePhoneIdentifier(value: string) {
  return /^[+\d\s\-()]{6,}$/.test(value.trim());
}

function PrimaryButton({ pending, disabled, children }: { pending: boolean; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="submit" disabled={disabled || pending}
      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-[16px] font-semibold text-white transition hover:bg-brand-deep disabled:cursor-not-allowed disabled:opacity-70">
      {pending && <LoaderCircle className="h-5 w-5 animate-spin" />}
      {children}
    </button>
  );
}

function IconInput({
  icon,
  children
}: {
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-2 flex h-[46px] min-w-0 flex-1 items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 transition focus-within:border-brand/55 focus-within:ring-4 focus-within:ring-brand/10">
      <span className="text-slate-400">{icon}</span>
      {children}
    </div>
  );
}

export function LoginMethodPanel({
  mode = 'modal',
  allowGuest = AUTH_ENABLE_GUEST,
  projectTitle,
  onClose,
  onSuccess
}: {
  mode?: 'card' | 'popover' | 'modal' | 'desktop';
  allowGuest?: boolean;
  projectTitle?: string;
  onClose?: () => void;
  onSuccess?: () => void;
}) {
  const [activeView, setActiveView] = useState<AuthView>('password');
  const [passwordMode, setPasswordMode] = useState<PasswordMode>('login');
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [signupCode, setSignupCode] = useState('');
  const [signupCodeSent, setSignupCodeSent] = useState(false);
  const [signupEmail, setSignupEmail] = useState('');
  const [signupResendIn, setSignupResendIn] = useState(0);
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [pending, setPending] = useState<
    | ''
    | 'guest'
    | 'password'
    | 'register'
    | 'resend-signup'
    | 'verify-signup'
    | 'send-code'
    | 'verify-code'
  >('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState<AuthErrorField>('form');

  const accountLabel = AUTH_ENABLE_PHONE ? '邮箱或手机号' : '邮箱';
  const accountPlaceholder = AUTH_ENABLE_PHONE ? '请输入邮箱或手机号' : '请输入邮箱地址';
  const isEmailAccount = isEmailIdentifier(account);
  const passwordPending = pending === 'password' || pending === 'register' || pending === 'verify-signup';
  const passwordActionLabel = passwordMode === 'login'
    ? projectTitle ? '登录并保存' : '登录'
    : signupCodeSent ? '完成注册' : '发送注册验证码';

  const helperText = useMemo(() => {
    if (!account.trim()) {
      return AUTH_ENABLE_PHONE ? '输入邮箱或手机号继续' : '请输入邮箱继续';
    }

    if (isEmailAccount) {
      return '邮箱格式正确';
    }

    if (!AUTH_ENABLE_PHONE && looksLikePhoneIdentifier(account)) {
      return '当前暂未开放手机号登录，请使用邮箱';
    }

    return '请输入完整的邮箱地址';
  }, [account, isEmailAccount]);

  useEffect(() => {
    if (resendIn <= 0) {
      return undefined;
    }

    const timer = window.setTimeout(() => setResendIn((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  useEffect(() => {
    if (signupResendIn <= 0) {
      return undefined;
    }

    const timer = window.setTimeout(() => setSignupResendIn((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [signupResendIn]);

  function resetFeedback() {
    setError('');
    setMessage('');
    setErrorField('form');
  }

  function showError(message: string, field: AuthErrorField = 'form') {
    setMessage('');
    setError(message);
    setErrorField(field);
  }

  function resetSignupChallenge() {
    setSignupCode('');
    setSignupCodeSent(false);
    setSignupEmail('');
    setSignupResendIn(0);
  }

  function validateAccount(options: { emailOnly?: boolean } = {}) {
    const value = account.trim();
    if (!value) {
      showError(`请先输入${accountLabel}。`, 'account');
      return '';
    }

    if ((options.emailOnly || !AUTH_ENABLE_PHONE) && !isEmailIdentifier(value)) {
      if (looksLikePhoneIdentifier(value) && !AUTH_ENABLE_PHONE) {
        showError('当前暂未开放手机号登录，请使用邮箱完成登录或注册。', 'account');
        return '';
      }

      showError('请输入完整的邮箱地址，例如 name@example.com。', 'account');
      return '';
    }

    return value;
  }

  async function runWithTimeout<T>(task: () => Promise<T>, timeoutMs = 25000) {
    let timer: number | undefined;

    try {
      return await Promise.race([
        task(),
        new Promise<never>((_, reject) => {
          timer = window.setTimeout(() => {
            reject(new Error('认证服务响应超时，请稍后重试。'));
          }, timeoutMs);
        })
      ]);
    } finally {
      if (timer) {
        window.clearTimeout(timer);
      }
    }
  }

  async function runTask<T>(
    key: typeof pending,
    task: () => Promise<T>,
    options: {
      closeOnSuccess?: boolean;
      successMessage?: string;
    } = {}
  ) {
    if (pending) {
      return null;
    }

    setPending(key);
    resetFeedback();

    try {
      const result = await runWithTimeout(task);
      if (options.successMessage) {
        setMessage(options.successMessage);
      }

      if (options.closeOnSuccess ?? true) {
        onSuccess?.();
      }

      return result;
    } catch (taskError) {
      showError(friendlyAuthErrorMessage(taskError));
      return null;
    } finally {
      setPending('');
    }
  }

  async function handlePasswordSubmit() {
    const identifier = validateAccount();
    if (!identifier) {
      return;
    }

    if (passwordMode === 'register' && signupCodeSent) {
      if (!signupCode.trim()) {
        showError('请输入注册邮件中的 6 位验证码。', 'code');
        return;
      }

      const result = await runTask(
        'verify-signup',
        () => verifySignupConfirmationCode(signupEmail || identifier, signupCode.trim()),
        { successMessage: '注册完成，已经进入当前会话。' }
      );

      if (result) {
        resetSignupChallenge();
      }

      return;
    }

    if (!password.trim()) {
      showError('请输入密码。', 'password');
      return;
    }

    if (password.length < 6) {
      showError('密码至少需要 6 位。', 'password');
      return;
    }

    if (passwordMode === 'register' && password !== passwordConfirm) {
      showError('两次输入的密码不一致。', 'passwordConfirm');
      return;
    }

    if (passwordMode === 'login') {
      await runTask('password', () => signInWithPasswordAccount({ identifier, password }));
      return;
    }

    const result = await runTask(
      'register',
      () => signUpWithPasswordAccount({ identifier, password }),
      { closeOnSuccess: false }
    );

    if (!result) {
      return;
    }

    if (result.status === 'signed_in') {
      setMessage('注册成功，已经自动进入当前会话。');
      onSuccess?.();
      return;
    }

    setSignupEmail(identifier);
    setSignupCode('');
    setSignupCodeSent(true);
    setSignupResendIn(60);
    setMessage(result.message);
  }

  async function handleResendSignupCode() {
    if (signupResendIn > 0) {
      return;
    }

    const email = signupEmail || validateAccount({ emailOnly: true });
    if (!email) {
      return;
    }

    const result = await runTask('resend-signup', () => resendSignupConfirmationCode(email), {
      closeOnSuccess: false,
      successMessage: '新的注册验证码已发送，请查看邮箱里的 6 位数字。'
    });

    if (result !== null) {
      setSignupEmail(email);
      setSignupCodeSent(true);
      setSignupResendIn(60);
    }
  }

  function handlePasswordReset() {
    if (pending) return;
    setActiveView('otp');
    setPassword('');
    setShowPassword(false);
    resetFeedback();
    if (!resendIn) void handleSendCode();
  }

  async function handleSendCode() {
    const email = validateAccount({ emailOnly: true });
    if (!email || resendIn > 0) {
      return;
    }

    const result = await runTask('send-code', () => sendEmailLoginCode(email), {
      closeOnSuccess: false,
      successMessage: '登录验证码已发送，请查看邮箱里的 6 位数字。'
    });

    if (result === null) {
      setOtpSent(false);
      setResendIn(0);
      return;
    }

    setOtpSent(true);
    setResendIn(60);
  }

  async function handleVerifyCode() {
    const email = validateAccount({ emailOnly: true });
    if (!email) {
      return;
    }

    if (!otpCode.trim()) {
      showError('请输入邮箱中的 6 位验证码。', 'code');
      return;
    }

    await runTask('verify-code', () => verifyEmailLoginCode(email, otpCode.trim()));
  }

  function switchToLogin(nextView: AuthView = 'password') {
    resetFeedback();
    resetSignupChallenge();
    setPasswordMode('login');
    setActiveView(nextView);
  }

  function switchToRegister() {
    resetFeedback();
    resetSignupChallenge();
    setActiveView('password');
    setPasswordMode('register');
  }

  function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (activeView === 'password') {
      void handlePasswordSubmit();
      return;
    }

    if (otpCode.trim()) {
      void handleVerifyCode();
      return;
    }

    void handleSendCode();
  }

  function openLegalPage(path: '/terms' | '/privacy') {
    const href = `${SEEKOFFER_SITE_URL.replace(/\/$/, '')}${path}`;
    if ('__TAURI_INTERNALS__' in window) {
      void import('@tauri-apps/plugin-opener').then(({ openUrl }) => openUrl(href));
      return;
    }

    window.open(href, '_blank', 'noopener,noreferrer');
  }

  function handleDesktopLoginTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (pending) return;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();

    const tablist = event.currentTarget;
    const nextView =
      event.key === 'Home'
        ? 'password'
        : event.key === 'End'
          ? 'otp'
          : activeView === 'password'
            ? 'otp'
            : 'password';
    switchToLogin(nextView);
    const nextIndex = nextView === 'password' ? 0 : 1;
    window.requestAnimationFrame(() => {
      const tabs = tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]');
      tabs[nextIndex]?.focus();
    });
  }

  if (mode === 'desktop') {
    const registering = passwordMode === 'register';
    const desktopHeading = registering ? '创建寻鹿账号' : '登录寻鹿';
    const desktopDescription = registering
      ? signupCodeSent
        ? '输入邮件中的 6 位验证码，完成账号确认'
        : '使用邮箱创建账号，申请进度自动同步'
      : '继续管理你的申请、材料与截止提醒';
    const desktopActionLabel =
      activeView === 'otp'
        ? '验证并登录'
        : registering
          ? signupCodeSent
            ? '完成注册'
            : '发送注册验证码'
          : '登录';
    const desktopSubmitBusy = activeView === 'otp'
      ? pending === 'verify-code'
      : passwordPending;
    const desktopSubmitDisabled = Boolean(pending) || (activeView === 'otp' && otpCode.length !== 6);

    return (
      <section
        className="desktop-login-method-panel"
        aria-labelledby="desktop-login-title"
        data-auth-view={activeView}
        data-auth-mode={registering ? 'register' : 'login'}
        data-feedback-state={desktopSubmitBusy ? 'pending' : error ? 'error' : message ? 'success' : 'idle'}
      >
        <header className="desktop-login-card-header">
          <h1 id="desktop-login-title">{desktopHeading}</h1>
          <p>{desktopDescription}</p>
        </header>

        <form
          className="desktop-login-form"
          onSubmit={handleFormSubmit}
          aria-busy={Boolean(pending)}
        >
          {!registering ? (
            <div
              className="desktop-login-tabs"
              role="tablist"
              aria-label="登录方式"
              onKeyDown={handleDesktopLoginTabKeyDown}
            >
              <button
                id="desktop-login-tab-password"
                type="button"
                role="tab"
                aria-selected={activeView === 'password'}
                aria-controls="desktop-login-tabpanel"
                tabIndex={activeView === 'password' ? 0 : -1}
                data-state={activeView === 'password' ? 'active' : 'idle'}
                onClick={() => switchToLogin('password')}
                disabled={Boolean(pending)}
              >
                密码登录
              </button>
              <button
                id="desktop-login-tab-otp"
                type="button"
                role="tab"
                aria-selected={activeView === 'otp'}
                aria-controls="desktop-login-tabpanel"
                tabIndex={activeView === 'otp' ? 0 : -1}
                data-state={activeView === 'otp' ? 'active' : 'idle'}
                onClick={() => switchToLogin('otp')}
                disabled={Boolean(pending)}
              >
                验证码登录
              </button>
            </div>
          ) : (
            <div className="desktop-register-context">
              <span>{signupCodeSent ? '验证注册邮箱' : '邮箱注册'}</span>
              <button type="button" onClick={() => switchToLogin('password')}>
                返回登录
              </button>
            </div>
          )}

          <div
            id="desktop-login-tabpanel"
            className="desktop-login-fields"
            role={!registering ? 'tabpanel' : undefined}
            aria-labelledby={!registering ? `desktop-login-tab-${activeView}` : undefined}
          >
            <label className="desktop-login-field">
              <span className="sr-only">邮箱地址</span>
              <span className="desktop-login-field-icon" aria-hidden="true">
                <Mail />
              </span>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                value={account}
                readOnly={signupCodeSent}
                disabled={Boolean(pending)}
                onChange={(event) => {
                  setAccount(event.target.value);
                  resetFeedback();
                  resetSignupChallenge();
                }}
                placeholder="邮箱地址"
                aria-invalid={Boolean(error) && errorField === 'account'}
                aria-describedby={message || error ? 'desktop-auth-feedback' : undefined}
              />
            </label>

            {account.trim() && !isEmailAccount ? (
              <p className="desktop-login-field-hint">{helperText}</p>
            ) : null}

            {activeView === 'password' && !signupCodeSent ? (
              <>
                <label className="desktop-login-field">
                  <span className="sr-only">密码</span>
                  <span className="desktop-login-field-icon" aria-hidden="true">
                    <KeyRound />
                  </span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={registering ? 'new-password' : 'current-password'}
                    disabled={Boolean(pending)}
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      resetFeedback();
                    }}
                    placeholder={registering ? '设置密码（至少 6 位）' : '请输入密码'}
                    aria-invalid={Boolean(error) && errorField === 'password'}
                    aria-describedby={message || error ? 'desktop-auth-feedback' : undefined}
                  />
                  <button
                    type="button"
                    className="desktop-login-field-action"
                    onClick={() => setShowPassword((current) => !current)}
                    disabled={Boolean(pending)}
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    title={showPassword ? '隐藏密码' : '显示密码'}
                  >
                    <Eye />
                  </button>
                </label>

                {registering ? (
                  <label className="desktop-login-field">
                    <span className="sr-only">确认密码</span>
                    <span className="desktop-login-field-icon" aria-hidden="true">
                      <ShieldCheck />
                    </span>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      disabled={Boolean(pending)}
                      value={passwordConfirm}
                      onChange={(event) => {
                        setPasswordConfirm(event.target.value);
                        resetFeedback();
                      }}
                      placeholder="再次输入密码"
                      aria-invalid={Boolean(error) && errorField === 'passwordConfirm'}
                      aria-describedby={message || error ? 'desktop-auth-feedback' : undefined}
                    />
                  </label>
                ) : (
                  <div className="desktop-login-assist">
                    <button
                      type="button"
                      onClick={() => void handlePasswordReset()}
                      disabled={Boolean(pending)}
                    >
                      {pending === 'send-code' ? '正在发送…' : '忘记密码？用验证码登录'}
                    </button>
                  </div>
                )}
              </>
            ) : null}

            {activeView === 'password' && registering && signupCodeSent ? (
              <div className="desktop-login-code-block">
                <p>
                  验证码已发送至 <strong>{signupEmail || account}</strong>
                </p>
                <div>
                  <label className="desktop-login-field">
                    <span className="sr-only">注册验证码</span>
                    <span className="desktop-login-field-icon" aria-hidden="true">
                      <ShieldCheck />
                    </span>
                    <input
                      value={signupCode}
                      onChange={(event) => {
                        setSignupCode(event.target.value.replace(/\D/g, '').slice(0, 6));
                        resetFeedback();
                      }}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      disabled={Boolean(pending)}
                      placeholder="6 位注册验证码"
                      aria-invalid={Boolean(error) && errorField === 'code'}
                      aria-describedby={message || error ? 'desktop-auth-feedback' : undefined}
                    />
                  </label>
                  <button
                    type="button"
                    className="desktop-login-code-action"
                    onClick={() => void handleResendSignupCode()}
                    disabled={Boolean(pending) || signupResendIn > 0}
                  >
                    {pending === 'resend-signup' ? <LoaderCircle className="desktop-login-spinner" aria-hidden="true" /> : null}
                    {signupResendIn > 0 ? `${signupResendIn}s` : '重新发送'}
                  </button>
                </div>
              </div>
            ) : null}

            {activeView === 'otp' ? (
              <div className="desktop-login-code-row">
                <label className="desktop-login-field">
                  <span className="sr-only">邮箱验证码</span>
                  <span className="desktop-login-field-icon" aria-hidden="true">
                    <ShieldCheck />
                  </span>
                  <input
                    value={otpCode}
                    onChange={(event) => {
                      setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 6));
                      resetFeedback();
                    }}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    disabled={Boolean(pending)}
                    placeholder="6 位邮箱验证码"
                    aria-invalid={Boolean(error) && errorField === 'code'}
                    aria-describedby={message || error ? 'desktop-auth-feedback' : undefined}
                  />
                </label>
                <button
                  type="button"
                  className="desktop-login-code-action"
                  onClick={() => void handleSendCode()}
                  disabled={Boolean(pending) || resendIn > 0 || !isEmailAccount}
                >
                  {pending === 'send-code' ? <LoaderCircle className="desktop-login-spinner" aria-hidden="true" /> : null}
                  {resendIn > 0 ? `${resendIn}s` : otpSent ? '重新发送' : '发送验证码'}
                </button>
              </div>
            ) : null}
          </div>

          <div
            className="desktop-login-feedback-slot"
            aria-live="polite"
            aria-atomic="true"
            data-feedback-state={message ? 'success' : error ? 'error' : 'idle'}
          >
            {message ? (
              <div id="desktop-auth-feedback" className="desktop-login-feedback desktop-login-feedback--success" role="status">
                {message}
              </div>
            ) : error ? (
              <div id="desktop-auth-feedback" className="desktop-login-feedback desktop-login-feedback--error" role="alert">
                {error}
              </div>
            ) : (
              <span aria-hidden="true" />
            )}
          </div>

          <button
            type="submit"
            className="desktop-login-primary"
            disabled={desktopSubmitDisabled}
            aria-busy={desktopSubmitBusy}
            data-feedback-state={desktopSubmitBusy ? 'pending' : 'idle'}
          >
            {desktopSubmitBusy ? <LoaderCircle className="desktop-login-spinner" aria-hidden="true" /> : null}
            <span>{desktopSubmitBusy ? '正在处理…' : desktopActionLabel}</span>
          </button>

          <p className="desktop-login-legal">
            继续即表示你已阅读并同意
            <button type="button" onClick={() => openLegalPage('/terms')}>《用户协议》</button>
            与
            <button type="button" onClick={() => openLegalPage('/privacy')}>《隐私政策》</button>
          </p>

          <div className="desktop-login-register-link">
            {registering ? (
              <>
                <span>已有账号？</span>
                <button type="button" onClick={() => switchToLogin('password')}>现在登录</button>
              </>
            ) : (
              <>
                <span>还没有账号？</span>
                <button type="button" onClick={switchToRegister}>立即注册</button>
              </>
            )}
          </div>

          <div className="desktop-login-security-note" role="note" aria-label="账号安全说明">
            <ShieldCheck aria-hidden="true" />
            <p>
              <strong>安全登录</strong>
              <span>账号信息仅用于身份验证与申请数据同步</span>
            </p>
          </div>
        </form>
      </section>
    );
  }

  return (
    <section className="relative mx-auto w-full max-w-[456px] bg-white text-[14px]">
      <form className="px-5 py-7 sm:p-[32px]" onSubmit={handleFormSubmit}>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="关闭"
            className="absolute right-3 top-4 inline-flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 sm:right-5">
            <X size={20} />
          </button>
        )}
        <div className="flex items-center gap-3 pr-9 text-[20px] font-semibold text-brand">
          <Image src="/logo.png" alt="" width={42} height={42} className="rounded-xl" />
          {projectTitle ? '保存到申请清单' : '寻鹿 Seekoffer'}
        </div>
        {projectTitle && (
          <p className="mt-3 rounded-xl bg-[#eff6f3] px-4 py-3 text-[14px] leading-6 text-brand [overflow-wrap:anywhere]">
            {projectTitle}
          </p>
        )}
        {passwordMode === 'login' ? (
          <div role="group" aria-label="登录方式" className="mt-4 flex gap-7 border-b border-slate-200">
            {(['password', 'otp'] as const).map(option => (
              <button key={option} type="button" disabled={!!pending} aria-pressed={activeView === option}
                className="-mb-px min-h-[44px] border-b-2 border-transparent text-[15px] font-semibold text-slate-500 transition hover:text-brand aria-pressed:border-brand aria-pressed:text-brand"
                onClick={() => switchToLogin(option)}>
                {option === 'password' ? '密码登录' : '验证码登录'}
              </button>
            ))}
          </div>
        ) : <h3 className="mt-5 text-[18px] font-semibold text-ink">注册寻鹿账号</h3>}

        <div className="mt-4 space-y-4">
          <label className="block">
            <span className="font-medium text-slate-700">{accountLabel}</span>
            <IconInput icon={<Mail className="h-5 w-5" />}>
              <input
                type={AUTH_ENABLE_PHONE ? 'text' : 'email'}
                inputMode={AUTH_ENABLE_PHONE ? 'text' : 'email'}
                autoComplete="email"
                value={account}
                disabled={!!pending}
                onChange={(event) => {
                  setAccount(event.target.value);
                  setOtpCode('');
                  setOtpSent(false);
                  setResendIn(0);
                  resetFeedback();
                  resetSignupChallenge();
                }}
                placeholder={accountPlaceholder}
                className="h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-slate-400"
              />
            </IconInput>
            {account.trim() && !isEmailAccount && !AUTH_ENABLE_PHONE && (
              <span className="mt-1.5 block text-[13px] text-amber-700">{helperText}</span>
            )}
          </label>

          {activeView === 'password' ? (
            <div className="space-y-4">
              {!signupCodeSent ? (
                <>
                  <label className="block">
                    <span className="font-medium text-slate-700">密码</span>
                    <IconInput icon={<KeyRound className="h-5 w-5" />}>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={passwordMode === 'login' ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(event) => {
                          setPassword(event.target.value);
                          resetFeedback();
                        }}
                        placeholder="请输入密码"
                        className="h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-slate-400"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((current) => !current)}
                        className="-mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-500 hover:text-brand"
                        aria-label={showPassword ? '隐藏密码' : '显示密码'}
                      >
                        {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </IconInput>
                  </label>

                  {passwordMode === 'register' ? (
                    <label className="block">
                      <span className="font-medium text-slate-700">确认密码</span>
                      <IconInput icon={<KeyRound className="h-5 w-5" />}>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={passwordConfirm}
                          onChange={(event) => {
                            setPasswordConfirm(event.target.value);
                            resetFeedback();
                          }}
                          placeholder="再次输入密码"
                          className="h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-slate-400"
                        />
                      </IconInput>
                    </label>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-slate-600">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(event) => setRememberMe(event.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 accent-brand"
                        />
                        记住我
                      </label>
                      <button
                        type="button"
                        onClick={() => void handlePasswordReset()}
                        disabled={!!pending}
                        className="inline-flex items-center gap-1 font-semibold text-brand transition hover:text-brand-deep disabled:text-slate-400"
                      >
                        {pending === 'send-code' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}
                        {pending === 'send-code' ? '发送中...' : '忘记密码？用验证码登录'}
                      </button>
                    </div>
                  )}
                </>
              ) : null}

              {passwordMode === 'register' && signupCodeSent ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 [overflow-wrap:anywhere]">
                  <div className="flex items-start gap-2 text-sm leading-6 text-emerald-800">
                    <Mail className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      注册验证码已发送至 <strong>{signupEmail || account}</strong>，请输入邮件里的 6 位数字完成注册。
                    </span>
                  </div>
                  <div className="mt-4 flex gap-3">
                    <input
                      value={signupCode}
                      onChange={(event) => {
                        setSignupCode(event.target.value.replace(/\D/g, '').slice(0, 6));
                        resetFeedback();
                      }}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="6 位注册验证码"
                      className="h-[52px] min-w-0 flex-1 rounded-xl border border-emerald-200 bg-white px-4 text-base outline-none transition placeholder:text-slate-400 focus:border-brand/50 focus:ring-4 focus:ring-brand/10"
                    />
                    <button
                      type="button"
                      onClick={() => void handleResendSignupCode()}
                      disabled={pending === 'resend-signup' || signupResendIn > 0}
                      className="inline-flex h-[52px] shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:text-emerald-400"
                    >
                      {pending === 'resend-signup' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                      {signupResendIn > 0 ? `${signupResendIn}s` : '重发'}
                    </button>
                  </div>
                </div>
              ) : null}

              <PrimaryButton pending={passwordPending} disabled={!!pending}>
                {passwordPending ? '处理中...' : passwordActionLabel}
              </PrimaryButton>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label htmlFor="web-otp" className="font-medium text-slate-700">邮箱验证码</label>
                <div className="flex gap-2">
                  <IconInput icon={<ShieldCheck className="h-5 w-5" />}>
                    <input
                      id="web-otp"
                      value={otpCode}
                      onChange={(event) => {
                        setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 6));
                        resetFeedback();
                      }}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="6 位验证码"
                      className="h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-slate-400"
                    />
                  </IconInput>
                  <button
                    type="button"
                    onClick={() => void handleSendCode()}
                    disabled={pending === 'send-code' || resendIn > 0}
                    className="mt-2 inline-flex h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:text-slate-400"
                  >
                    {pending === 'send-code' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                    {resendIn > 0 ? `${resendIn}s` : otpSent ? '重发' : '发送验证码'}
                  </button>
                </div>
              </div>
              <PrimaryButton pending={pending === 'verify-code'} disabled={!!pending || otpCode.length !== 6}>
                {pending === 'verify-code' ? '验证中...' : projectTitle ? '验证并保存' : '验证并登录'}
              </PrimaryButton>
            </div>
          )}
        </div>

        <div className="mt-3 space-y-3">
          {message ? (
            <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-700">
              {message}
            </div>
          ) : null}
          {error ? (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-6 text-rose-700">
              {error}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-center gap-x-4 text-brand">
            {passwordMode === 'login' ? (
              <button type="button" onClick={switchToRegister} disabled={!!pending} className="min-h-9 hover:underline">
                注册新账号
              </button>
            ) : (
              <button type="button" onClick={() => switchToLogin('password')} disabled={!!pending} className="min-h-9 hover:underline">
                已有账号？返回登录
              </button>
            )}
            {allowGuest ? (
              <button type="button" onClick={() => void runTask('guest', () => signInAsGuest())} disabled={!!pending}
                className="inline-flex min-h-9 items-center gap-2 hover:underline">
                {pending === 'guest' && <LoaderCircle size={16} className="animate-spin" />}
                访客体验
              </button>
            ) : null}
          </div>
          <p className="text-center text-[13px] leading-6 text-slate-500">
            {passwordMode === 'login' ? '登录' : '注册'}即表示同意
            <a className="text-brand hover:underline" href="/terms/" target="_blank" rel="noopener noreferrer">《用户协议》</a>
            和<a className="text-brand hover:underline" href="/privacy/" target="_blank" rel="noopener noreferrer">《隐私政策》</a>
          </p>
        </div>
      </form>
    </section>
  );
}
