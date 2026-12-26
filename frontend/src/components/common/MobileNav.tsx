import { NavLink } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

/** Nav grid shown under the header below `md`; every item stays visible. */
export const MobileNav = ({ items }: { items: NavItem[] }) => (
  <nav
    aria-label="Primary"
    className={`sticky top-0 z-30 grid gap-1.5 border-b border-ink-800 bg-ink-950/95 px-3 py-2 backdrop-blur md:hidden ${
      items.length > 2 ? 'grid-cols-3' : 'grid-cols-2'
    }`}
  >
    {items.map(({ to, label, icon: Icon, end }) => (
      <NavLink
        key={to}
        to={to}
        end={end}
        className={({ isActive }) =>
          `flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-1.5 text-center text-[11px] leading-tight min-[420px]:flex-row min-[420px]:gap-1.5 min-[420px]:text-xs font-medium transition-colors ${
            isActive ? 'bg-accent-500/15 text-accent-300' : 'text-ink-300 hover:bg-ink-800'
          }`
        }
      >
        <Icon size={14} />
        {label}
      </NavLink>
    ))}
  </nav>
);
