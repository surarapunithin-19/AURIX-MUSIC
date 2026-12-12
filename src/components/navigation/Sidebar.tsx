import React from 'react';
import { motion } from 'motion/react';
import {
  Bell,
  Compass,
  Home,
  Library,
  ListMusic,
  Mic2,
  Radio,
  Search,
  Settings,
  Shield,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import { useAurixStore } from '../../store/useAurixStore';
import type { NavSection } from '../../types/aurix';
import { AurixLogo } from '../common/AurixLogo';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { UserAvatar } from '../common/UserAvatar';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const primaryNav: NavItem[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'library', label: 'Your Library', icon: Library },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'artists', label: 'Artists', icon: Mic2 },
  { id: 'discover-ai', label: 'Discover AI', icon: Sparkles },
  { id: 'friends', label: 'Friends', icon: Users },
  { id: 'jam', label: 'Jam with Friends', icon: Radio },
];

const accountNav: NavItem[] = [
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'admin', label: 'Admin', icon: Shield },
];

const PILL_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 36,
  mass: 0.85,
};

export const Sidebar: React.FC = () => {
  const { activeNav, setNav, authStatus, user, notifications, setAuthModalOpen } = useAurixStore();
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <aside
      aria-label="Primary navigation"
      className="hidden md:flex fixed top-4 left-4 bottom-4 w-60 lg:w-64 flex-col rounded-[30px] liquid-glass-floating overflow-hidden z-20"
    >
      {/* Brand Header */}
      <div className="px-5 pt-6 pb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setNav('home')}
          className="glass-tap flex items-center gap-2.5 text-left focus-visible:outline focus-visible:outline-white rounded-xl"
        >
          <AurixLogo className="w-6 h-6 text-[#F5F5F5]" />
          <span className="font-display text-lg font-bold tracking-[0.22em] text-[#F5F5F5] block whitespace-nowrap">
            AURIX
          </span>
        </button>
      </div>

      {/* Main Nav with Fluid Spring Liquid Glass Pill */}
      <nav className="flex-1 overflow-y-auto px-3 space-y-5">
        <div className="space-y-1">
          {primaryNav.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setNav(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative glass-tap w-full flex items-center gap-3 px-4 py-2.5 rounded-full text-sm font-medium whitespace-nowrap transition-colors duration-150 ${
                  active
                    ? 'text-white'
                    : 'text-[#A8A8A8] hover:text-[#F5F5F5] hover:bg-white/[0.05]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="aurix-sidebar-glass-pill"
                    transition={PILL_SPRING}
                    className="absolute inset-0 rounded-full liquid-glass-pill pointer-events-none"
                  />
                )}
                <Icon className="relative z-10 w-4 h-4 shrink-0" />
                <span className="relative z-10 truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="pt-4 border-t border-white/12 space-y-1">
          {accountNav.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setNav(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative glass-tap w-full flex items-center justify-between gap-3 px-4 py-2.5 rounded-full text-sm font-medium whitespace-nowrap transition-colors duration-150 ${
                  active
                    ? 'text-white'
                    : 'text-[#A8A8A8] hover:text-[#F5F5F5] hover:bg-white/[0.05]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="aurix-sidebar-glass-pill"
                    transition={PILL_SPRING}
                    className="absolute inset-0 rounded-full liquid-glass-pill pointer-events-none"
                  />
                )}
                <span className="relative z-10 flex items-center gap-3 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="relative z-10 text-xs font-mono-tabular text-[#F5F5F5]">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Footer: PWA Install + User Account */}
      <div className="p-3.5 border-t border-white/10 space-y-2.5">
        <PWAInstallButton />

        {user ? (
          <button
            type="button"
            onClick={() => setNav('profile')}
            className="glass-tap w-full flex items-center gap-2.5 p-2 rounded-2xl hover:bg-white/[0.06] transition-colors text-left"
          >
            <UserAvatar
              avatarUrl={user.avatarUrl}
              avatarId={user.avatarId}
              avatarUpdatedAt={user.avatarUpdatedAt}
              displayName={user.displayName}
              username={user.username}
              seed={user.id}
              className="w-8 h-8"
              textClassName="text-[11px]"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[#F5F5F5] truncate">{user.displayName}</p>
              <p className="text-[11px] text-[#7A7A7A] truncate">@{user.username}</p>
            </div>
          </button>
        ) : authStatus === 'checking' ? (
          <div
            aria-label="Restoring session"
            className="w-full h-10 rounded-full aurix-skeleton"
          />
        ) : (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="glass-tap w-full py-2.5 px-3 rounded-full bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white transition-colors whitespace-nowrap shadow-[0_6px_18px_-6px_rgba(255,255,255,0.4)]"
          >
            Sign In / Join AURIX
          </button>
        )}
      </div>
    </aside>
  );
};
