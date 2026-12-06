import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Mail,
  Recycle,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  DEMO_REVIEWER_EMAIL,
  DEMO_REVIEWER_PASSWORD,
  isSupabaseConfigured,
} from '../config/supabaseConfig';
import { getOAuthRedirectUrl, getSupabaseClient } from '../lib/supabaseClient';

export function AuthPage() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const configured = isSupabaseConfigured();

  async function handleEmailAuth(e: FormEvent) {
    e.preventDefault();
    if (!configured) {
      setError('Supabase environment keys are not configured yet.');
      return;
    }
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const supabase = getSupabaseClient();
      if (mode === 'signin') {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInErr) throw signInErr;
      } else {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: getOAuthRedirectUrl(),
          },
        });
        if (signUpErr) throw signUpErr;
        if (!data.session) {
          setNotice(
            'Account created! Check your inbox to confirm your email, or sign in with the Demo Reviewer Account.'
          );
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    if (!configured) {
      setError('Supabase environment keys are not configured yet.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const supabase = getSupabaseClient();
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getOAuthRedirectUrl(),
        },
      });
      if (oauthErr) throw oauthErr;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Google OAuth sign-in failed.'
      );
      setLoading(false);
    }
  }

  function handleFillDemo() {
    setMode('signin');
    setEmail(DEMO_REVIEWER_EMAIL);
    setPassword(DEMO_REVIEWER_PASSWORD);
    setError(null);
    setNotice(
      DEMO_REVIEWER_PASSWORD
        ? 'Demo reviewer credentials filled. Click "Sign In" to access the live MRF console.'
        : 'Demo email filled. Awaiting reviewer password configuration.'
    );
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-mineral px-4 py-10 sm:px-6 lg:px-8">
      <div className="mx-auto grid w-full max-w-5xl gap-8 lg:grid-cols-12 lg:items-center">
        {/* Left brand & value summary */}
        <div className="space-y-6 lg:col-span-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3.5 py-1.5 text-xs font-semibold text-forest shadow-sm">
            <Recycle className="h-4 w-4" />
            <span>SortLoop Ecosystem v2.0 · MRF &amp; Edge AI</span>
          </div>

          <h1 className="font-display text-4xl font-extrabold tracking-tight text-ink sm:text-5xl">
            Every material has a{' '}
            <span className="text-forest underline decoration-peach decoration-4 underline-offset-4">
              verified next chapter.
            </span>
          </h1>

          <p className="text-base leading-relaxed text-muted">
            Sign in to the Material Recovery Facility (MRF) console to review
            mobile collector intakes in real time, override CNN classifications,
            run local ONNX Web inference, and generate AI shift briefings.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-line bg-white p-4">
              <div className="mb-1.5 flex items-center gap-2 text-sm font-bold text-ink">
                <ShieldCheck className="h-4 w-4 text-forest" />
                Human-in-the-Loop QA
              </div>
              <p className="text-xs leading-relaxed text-muted">
                Verify or override collector CNN predictions synced directly
                from the SortLoop Android app.
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-white p-4">
              <div className="mb-1.5 flex items-center gap-2 text-sm font-bold text-ink">
                <Sparkles className="h-4 w-4 text-forest" />
                ONNX Web + AI Advisor
              </div>
              <p className="text-xs leading-relaxed text-muted">
                Zero-server browser CNN inference paired with xKiro-powered
                contamination advisories.
              </p>
            </div>
          </div>
        </div>

        {/* Right auth card */}
        <div className="rounded-2xl border border-line bg-white p-6 shadow-sm sm:p-8 lg:col-span-6">
          <div className="mb-6 flex items-center justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold text-ink">
                {mode === 'signin'
                  ? 'Operator Sign In'
                  : 'Create Operator Account'}
              </h2>
              <p className="mt-1 text-sm text-muted">
                Authenticated via Supabase Auth (Google OAuth &amp; Email)
              </p>
            </div>
          </div>

          {!configured && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Supabase configuration is pending backend handoff. Set{' '}
                <code>VITE_SUPABASE_URL</code> and{' '}
                <code>VITE_SUPABASE_ANON_KEY</code>.
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* 1-click Demo Reviewer fill */}
          <button
            type="button"
            onClick={handleFillDemo}
            className="mb-4 flex w-full items-center justify-center gap-2 rounded-xl border border-forest/30 bg-forest-light/70 px-4 py-2.5 text-sm font-semibold text-forest transition-colors hover:bg-forest-light"
          >
            <Sparkles className="h-4 w-4" />
            <span>Fill Demo Reviewer Account</span>
          </button>

          {/* Google Sign-In */}
          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleLogin}
            className="mb-5 flex w-full items-center justify-center gap-2.5 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink shadow-sm transition-colors hover:bg-mineral disabled:opacity-60"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

          <div className="relative mb-5 flex items-center">
            <div className="flex-grow border-t border-line" />
            <span className="mx-3 text-xs font-medium uppercase tracking-wider text-muted">
              or with email
            </span>
            <div className="flex-grow border-t border-line" />
          </div>

          <form onSubmit={handleEmailAuth} className="space-y-4">
            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted"
              >
                Email Address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="reviewer@sortloop.app"
                  className="w-full rounded-xl border border-line bg-mineral/50 py-2.5 pl-10 pr-3 text-sm text-ink outline-none focus:border-forest focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted"
              >
                Password
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full rounded-xl border border-line bg-mineral/50 py-2.5 pl-10 pr-3 text-sm text-ink outline-none focus:border-forest focus:bg-white"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-forest px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-forest-dark disabled:opacity-60"
            >
              {loading
                ? 'Authenticating…'
                : mode === 'signin'
                  ? 'Sign In to MRF Console'
                  : 'Create Account'}
            </button>
          </form>

          <div className="mt-5 text-center text-xs text-muted">
            {mode === 'signin' ? (
              <>
                New operator?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError(null);
                    setNotice(null);
                  }}
                  className="font-semibold text-forest hover:underline"
                >
                  Register an email account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                    setNotice(null);
                  }}
                  className="font-semibold text-forest hover:underline"
                >
                  Sign in instead
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
