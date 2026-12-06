import { useCallback, useEffect, useState } from 'react';
import {
  HashRouter,
  Navigate,
  Route,
  Routes,
} from 'react-router-dom';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured } from './config/supabaseConfig';
import { getSupabaseClient } from './lib/supabaseClient';
import { fetchIntakeLogs, fetchStations } from './lib/api';
import type { IntakeLog, Station } from './types';
import { Navbar } from './components/Navbar';
import { AuthPage } from './pages/AuthPage';
import { OperationsPage } from './pages/OperationsPage';
import { InferenceLabPage } from './pages/InferenceLabPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AiInsightsPage } from './pages/AiInsightsPage';

function AuthenticatedShell({
  user,
  onSignOut,
}: {
  user: User;
  onSignOut: () => Promise<void>;
}) {
  const [logs, setLogs] = useState<IntakeLog[]>([]);
  const [stations, setStations] = useState<Station[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [stationRows, logRows] = await Promise.all([
        fetchStations(),
        fetchIntakeLogs(150),
      ]);
      setStations(stationRows);
      setLogs(logRows);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load MRF workspace.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();

    const supabase = getSupabaseClient();
    const channel = supabase
      .channel('mrf-intake-logs')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'intake_logs' },
        () => {
          void loadData();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadData]);

  const pendingCount = logs.filter((l) => l.status === 'pending').length;

  return (
    <div className="min-h-screen bg-mineral text-ink">
      <Navbar
        user={user}
        pendingCount={pendingCount}
        onSignOut={() => void onSignOut()}
      />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
        {loadError && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            {loadError}
          </div>
        )}
        <Routes>
          <Route
            path="/operations"
            element={
              <OperationsPage
                logs={logs}
                stations={stations}
                loading={loading}
                onRefresh={loadData}
                onLogUpdated={(updated) =>
                  setLogs((prev) =>
                    prev.map((l) => (l.id === updated.id ? updated : l))
                  )
                }
              />
            }
          />
          <Route
            path="/lab"
            element={
              <InferenceLabPage
                user={user}
                stations={stations}
                onIntakeCreated={(created) =>
                  setLogs((prev) => [created, ...prev])
                }
              />
            }
          />
          <Route path="/analytics" element={<AnalyticsPage logs={logs} />} />
          <Route
            path="/ai-insights"
            element={<AiInsightsPage logs={logs} stations={stations} />}
          />
          <Route path="*" element={<Navigate to="/operations" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [initializing, setInitializing] = useState(true);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setInitializing(false);
      return;
    }

    const supabase = getSupabaseClient();
    supabase.auth
      .getSession()
      .then(({ data }) => {
        setSession(data.session ?? null);
      })
      .finally(() => {
        setInitializing(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => subscription.unsubscribe();
  }, []);

  async function handleSignOut() {
    const supabase = getSupabaseClient();
    await supabase.auth.signOut();
    setSession(null);
  }

  if (initializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-mineral text-sm font-medium text-muted">
        Initializing SortLoop Ecosystem v2.0…
      </div>
    );
  }

  return (
    <HashRouter>
      {session?.user ? (
        <AuthenticatedShell user={session.user} onSignOut={handleSignOut} />
      ) : (
        <Routes>
          <Route path="*" element={<AuthPage />} />
        </Routes>
      )}
    </HashRouter>
  );
}

export default App;
