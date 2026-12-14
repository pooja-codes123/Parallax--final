import { AlertCircle, KeyRound, Loader2, Lock, ShieldCheck, UserCheck, X } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import {
  ApiHttpError,
  BackendUnavailableError,
  fetchDemoAuthStatus,
  loginDemoAccount,
  startTemporaryDemoSession,
} from '../../services/api';
import { DemoAuthStatus, DemoAuthTokenResponse } from '../../types/parallax';

interface DemoLoginModalProps {
  open: boolean;
  expiredMessage?: string | null;
  onClose: () => void;
  onAuthenticated: (auth: DemoAuthTokenResponse) => Promise<void> | void;
}

export function DemoLoginModal({
  open,
  expiredMessage,
  onClose,
  onAuthenticated,
}: DemoLoginModalProps) {
  const [status, setStatus] = useState<DemoAuthStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submittingLogin, setSubmittingLogin] = useState(false);
  const [submittingTempSession, setSubmittingTempSession] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [statusReloadTick, setStatusReloadTick] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setFormError(null);
    setStatusError(null);
    setLoadingStatus(true);

    fetchDemoAuthStatus()
      .then((res) => {
        if (!cancelled) {
          setStatus(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setStatus(null);
          setStatusError(
            err instanceof Error
              ? err.message
              : 'Unable to check server demo authentication status.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingStatus(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, statusReloadTick]);

  if (!open) return null;

  const isBusy = submittingLogin || submittingTempSession;

  const handleCredentialLogin = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (!email.trim() || !password) {
      setFormError('Enter both demo account email and password.');
      return;
    }

    setSubmittingLogin(true);
    try {
      const auth = await loginDemoAccount(email.trim(), password);
      setPassword('');
      await onAuthenticated(auth);
    } catch (err) {
      if (err instanceof ApiHttpError) {
        setFormError(err.detail ?? err.message);
      } else if (err instanceof BackendUnavailableError) {
        setFormError(err.message);
      } else {
        setFormError('Unable to sign in to the pre-created demo account.');
      }
    } finally {
      setSubmittingLogin(false);
    }
  };

  const handleTemporarySession = async () => {
    setFormError(null);
    setSubmittingTempSession(true);
    try {
      const auth = await startTemporaryDemoSession();
      setPassword('');
      await onAuthenticated(auth);
    } catch (err) {
      if (err instanceof ApiHttpError) {
        setFormError(err.detail ?? err.message);
      } else if (err instanceof BackendUnavailableError) {
        setFormError(err.message);
      } else {
        setFormError('Unable to start temporary demo session.');
      }
    } finally {
      setSubmittingTempSession(false);
    }
  };

  const loginConfigured = Boolean(status?.credential_login_enabled);
  const tempSessionEnabled = Boolean(status?.allow_public_demo_session);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#343B38]/45 px-4 py-6 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="demo-account-modal-title"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-[#E5E2D9] bg-white p-6 shadow-xl">
        <button
          type="button"
          onClick={onClose}
          disabled={isBusy}
          className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#777A73] hover:bg-[#F7F5EF] hover:text-[#343B38] disabled:opacity-50"
          aria-label="Close demo login modal"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-start gap-3 pr-8">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#DCE8DF] text-[#557665]">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2
              id="demo-account-modal-title"
              className="font-display text-lg font-bold text-[#343B38]"
            >
              Pre-Created Demo Account
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[#777A73]">
              Sign in with the judge demo credentials configured on the server. Demo workspace data
              stays strictly isolated from real browser storage.
            </p>
          </div>
        </div>

        {expiredMessage && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#E6D3B3] bg-[#FDF8EF] px-3.5 py-2.5 text-xs text-[#8C5A2B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{expiredMessage}</span>
          </div>
        )}

        {loadingStatus && (
          <div className="mt-5 flex items-center gap-2 rounded-xl border border-[#E5E2D9] bg-[#F7F5EF] px-4 py-3 text-xs text-[#777A73]">
            <Loader2 className="h-4 w-4 animate-spin text-[#557665]" aria-hidden="true" />
            <span>Verifying server demo authentication status...</span>
          </div>
        )}

        {statusError && !loadingStatus && (
          <div className="mt-4 flex items-start justify-between gap-2.5 rounded-xl border border-[#E5C6C3] bg-[#FDF3F2] px-3.5 py-2.5 text-xs text-[#9C3E38]">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{statusError}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusReloadTick((tick) => tick + 1)}
              className="shrink-0 font-semibold underline hover:no-underline"
            >
              Retry
            </button>
          </div>
        )}

        {!loadingStatus && status && !loginConfigured && (
          <div className="mt-4 rounded-xl border border-[#E5E2D9] bg-[#F7F5EF] p-3.5 text-xs leading-relaxed text-[#343B38]">
            <p className="font-semibold text-[#343B38]">
              {!status.demo_auth_configured
                ? 'Server Demo Auth Not Configured'
                : 'Demo Account Credentials Not Configured'}
            </p>
            <p className="mt-1 text-[#777A73]">
              {!status.demo_auth_configured ? (
                <>
                  Demo authentication fails closed cleanly when server signing configuration is unset.
                  Configure <code className="font-mono text-[#343B38]">DEMO_AUTH_SIGNING_KEY</code>{' '}
                  (32+ characters), <code className="font-mono text-[#343B38]">DEMO_ACCOUNT_EMAIL</code>,
                  and <code className="font-mono text-[#343B38]">DEMO_ACCOUNT_PASSWORD</code> (or{' '}
                  <code className="font-mono text-[#343B38]">DEMO_ACCOUNT_PASSWORD_HASH</code>) on the
                  backend server.
                </>
              ) : (
                <>
                  Server signing key is active, but credential login is disabled until{' '}
                  <code className="font-mono text-[#343B38]">DEMO_ACCOUNT_EMAIL</code> and{' '}
                  <code className="font-mono text-[#343B38]">DEMO_ACCOUNT_PASSWORD</code> (or{' '}
                  <code className="font-mono text-[#343B38]">DEMO_ACCOUNT_PASSWORD_HASH</code>) are set
                  on the backend server.
                </>
              )}
            </p>
          </div>
        )}

        <form onSubmit={handleCredentialLogin} className="mt-5 space-y-3.5">
          <div>
            <label
              htmlFor="demo-account-email"
              className="block text-xs font-medium text-[#343B38]"
            >
              Demo Account Email
            </label>
            <input
              id="demo-account-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={isBusy || (Boolean(status) && !loginConfigured)}
              placeholder="judge@parallax.example"
              className="mt-1.5 w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-3 py-2 text-sm text-[#343B38] placeholder:text-[#777A73]/60 focus:border-[#557665] focus:bg-white focus:outline-none disabled:opacity-50"
            />
          </div>

          <div>
            <label
              htmlFor="demo-account-password"
              className="block text-xs font-medium text-[#343B38]"
            >
              Demo Account Password
            </label>
            <input
              id="demo-account-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isBusy || (Boolean(status) && !loginConfigured)}
              placeholder="Enter judge demo password"
              className="mt-1.5 w-full rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-3 py-2 text-sm text-[#343B38] placeholder:text-[#777A73]/60 focus:border-[#557665] focus:bg-white focus:outline-none disabled:opacity-50"
            />
          </div>

          {formError && (
            <div className="flex items-start gap-2 rounded-lg border border-[#E5C6C3] bg-[#FDF3F2] px-3 py-2 text-xs text-[#9C3E38]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isBusy || (Boolean(status) && !loginConfigured)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#557665] px-4 py-2.5 text-sm font-medium text-white shadow-xs hover:bg-[#466253] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submittingLogin ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{submittingLogin ? 'Signing In...' : 'Sign In to Demo Account'}</span>
          </button>
        </form>

        {tempSessionEnabled && (
          <div className="mt-5 border-t border-[#E5E2D9] pt-4">
            <p className="text-xs font-medium text-[#343B38]">
              Optional: Credential-Less Temporary Demo Session
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#777A73]">
              Starts a short-lived temporary demo session instead of signing into the pre-created
              credentialed account.
            </p>
            <button
              type="button"
              onClick={handleTemporarySession}
              disabled={isBusy}
              className="mt-2.5 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#E5E2D9] bg-[#F7F5EF] px-4 py-2 text-xs font-medium text-[#343B38] hover:bg-[#E8EEE8] transition-colors disabled:opacity-50"
            >
              {submittingTempSession ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#557665]" aria-hidden="true" />
              ) : (
                <UserCheck className="h-3.5 w-3.5 text-[#557665]" aria-hidden="true" />
              )}
              <span>
                {submittingTempSession
                  ? 'Starting Temporary Session...'
                  : 'Start Temporary Demo Session (No Password)'}
              </span>
            </button>
          </div>
        )}

        <div className="mt-4 flex items-center gap-2 rounded-lg bg-[#F7F5EF] px-3 py-2 text-[11px] text-[#777A73]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#557665]" aria-hidden="true" />
          <span>
            Scoped strictly as <code className="font-mono text-[#343B38]">demo_judge</code> ·
            Bearer token stored in memory only · real workspace preserved.
          </span>
        </div>
      </div>
    </div>
  );
}
