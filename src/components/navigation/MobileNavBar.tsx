import React from 'react';
import { motion } from 'motion/react';
import { Home, Library, Radio, Search, User } from 'lucide-react';
import { useAurixStore } from '../../store/useAurixStore';
import type { NavSection } from '../../types/aurix';

const mobileTabs: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'jam', label: 'Jam', icon: Radio },
  { id: 'profile', label: 'Profile', icon: User },
];

const DOCK_SPRING = {
  type: 'spring' as const,
  stiffness: 500,
  damping: 38,
  mass: 0.8,
};

export const MobileNavBar: React.FC = () => {
  const { activeNav, setNav, isSearchInputFocused } = useAurixStore();

  if (isSearchInputFocused) return null;

  return (
    <>
      <div
        aria-hidden="true"
        className="md:hidden pointer-events-none fixed inset-x-0 bottom-0 h-44 z-[15] aurix-bottom-scrim"
      />
      <nav
        data-testid="mobile-bottom-nav"
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-3 right-3 z-30 liquid-glass-floating !bg-[#111114]/90 rounded-full px-1.5 py-1.5"
      >
      <div className="grid grid-cols-5 items-center gap-0.5">
        {mobileTabs.map((tab) => {
          const Icon = tab.icon;
          const active =
            activeNav === tab.id ||
            (tab.id === 'library' && activeNav === 'playlists') ||
            (tab.id === 'search' && activeNav === 'explore');
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setNav(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative glass-tap min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-full transition-colors duration-150 ${
                active ? 'text-white' : 'text-[#A8A8A8]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="aurix-mobile-glass-droplet"
                  transition={DOCK_SPRING}
                  className="absolute inset-0 rounded-full liquid-glass-pill pointer-events-none"
                />
              )}
              <Icon className="relative z-10 w-[19px] h-[19px]" />
              <span className="relative z-10 text-[10px] font-medium tracking-tight whitespace-nowrap">
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
    </>
  );
};
