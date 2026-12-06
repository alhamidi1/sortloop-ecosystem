import { NavLink } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Cpu,
  LogOut,
  Recycle,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import type { User } from '@supabase/supabase-js';

interface NavbarProps {
  user: User;
  pendingCount: number;
  onSignOut: () => void;
}

const navItems = [
  { to: '/operations', label: 'MRF Operations', icon: Activity },
  { to: '/lab', label: 'ONNX CNN Lab', icon: Cpu },
  { to: '/analytics', label: 'Model Benchmarks', icon: BarChart3 },
  { to: '/ai-insights', label: 'AI Shift & Advisor', icon: Sparkles },
];

export function Navbar({ user, pendingCount, onSignOut }: NavbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-forest text-white shadow-sm">
            <Recycle className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display text-lg font-bold tracking-tight text-ink">
                SortLoop<span className="text-forest">.</span>
              </span>
              <span className="rounded-full bg-forest-light px-2.5 py-0.5 font-mono text-[11px] font-semibold text-forest">
                v2.0 MRF
              </span>
            </div>
            <p className="text-xs text-muted">
              Material Intelligence &amp; Recovery Console
            </p>
          </div>
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex flex-wrap items-center gap-1.5"
        >
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-forest text-white shadow-sm'
                    : 'text-ink hover:bg-forest-light/70'
                }`
              }
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
              {to === '/operations' && pendingCount > 0 && (
                <span className="ml-1 rounded-full bg-peach px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink">
                  {pendingCount}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-2 rounded-lg border border-line bg-mineral px-3 py-1.5 text-xs text-ink sm:flex">
            <UserIcon className="h-3.5 w-3.5 text-forest" />
            <span className="max-w-[160px] truncate font-medium">
              {user.email || 'Operator'}
            </span>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-mineral"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
