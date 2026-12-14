import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Compass,
  Disc3,
  Flame,
  Lock,
  Moon,
  Radio,
  Share2,
  Users,
} from 'lucide-react';
import { useAurixStore } from '../../store/useAurixStore';
import type { AchievementBadge } from '../../types/aurix';
import { BadgeShareSheet } from './BadgeShareSheet';

function BadgeIcon({ glyph, unlocked }: { glyph: AchievementBadge['glyph']; unlocked: boolean }) {
  const cls = `w-5 h-5 ${unlocked ? 'text-[#FFB347]' : 'text-[#8E8E98]'}`;
  switch (glyph) {
    case 'flame':
      return <Flame className={cls} />;
    case 'disc':
      return <Disc3 className={cls} />;
    case 'moon':
      return <Moon className={cls} />;
    case 'compass':
      return <Compass className={cls} />;
    case 'users':
      return <Users className={cls} />;
    default:
      return <Radio className={cls} />;
  }
}

export const AchievementsPanel: React.FC = () => {
  const { user, achievements, syncAchievements } = useAurixStore();
  const [shareBadge, setShareBadge] = useState<AchievementBadge | null>(null);

  useEffect(() => {
    if (!user) return;
    if (!achievements || achievements.userId !== user.id) {
      void syncAchievements({ silent: true });
    }
  }, [user?.id]);

  if (!user) return null;

  const summary = achievements && achievements.userId === user.id ? achievements : null;
  const unlockedBadges = summary?.badges.filter((b) => b.unlocked) ?? [];
  const defaultShareTarget = unlockedBadges[0] ?? summary?.badges[0] ?? null;

  return (
    <section
      aria-labelledby="achievements-heading"
      data-testid="achievements-panel"
      className="liquid-glass-elevated rounded-[28px] p-5 sm:p-6 space-y-5 border border-white/15"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#FFB347]">
            <Award className="w-3.5 h-3.5" />
            <span>Achievements &amp; Streaks</span>
          </div>
          <h2 id="achievements-heading" className="text-xl font-semibold text-[#F5F5F7] mt-1">
            Listening Milestones
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.08] border border-white/12 text-xs text-[#F5F5F7]">
            <Flame className="w-3.5 h-3.5 text-[#FFB347]" />
            <span data-testid="achievements-streak-label" className="font-mono-tabular font-semibold">
              {summary?.streakDays ?? 0}d streak
            </span>
          </div>
          {defaultShareTarget && (
            <button
              type="button"
              data-testid="share-my-badge-btn"
              onClick={() => setShareBadge(defaultShareTarget)}
              className="glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share my badge</span>
            </button>
          )}
        </div>
      </div>

      {/* Next badge progress bar */}
      {summary?.nextBadge ? (
        <div
          data-testid="next-badge-progress"
          className="rounded-2xl bg-white/[0.06] border border-white/12 p-4 space-y-2"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[#F5F5F7]">
              Next badge: <strong className="text-[#FFB347]">{summary.nextBadge.title}</strong>
            </span>
            <span className="font-mono-tabular text-[#B8B8C4]">
              {summary.nextBadge.current} / {summary.nextBadge.target} ({summary.nextBadge.percent}%)
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#FFB347] to-[#F59E0B] transition-all duration-300"
              style={{ width: `${Math.max(4, summary.nextBadge.percent)}%` }}
            />
          </div>
          <p className="text-[11px] text-[#9A9AA6]">{summary.nextBadge.description}</p>
        </div>
      ) : summary && summary.unlockedCount === summary.badges.length ? (
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/30 p-3.5 text-xs text-emerald-100 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300" />
          <span>All {summary.badges.length} AURIX badges unlocked!</span>
        </div>
      ) : null}

      {/* 6 Badges Grid */}
      {summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {summary.badges.map((badge) => {
            const pct = Math.min(100, Math.round((badge.current / Math.max(1, badge.target)) * 100));
            return (
              <div
                key={badge.id}
                data-testid={`achievement-badge-${badge.id}`}
                className={`rounded-2xl p-4 border flex flex-col justify-between gap-3 transition-colors ${
                  badge.unlocked
                    ? 'bg-white/[0.09] border-white/22'
                    : 'bg-white/[0.03] border-white/10'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        badge.unlocked ? 'bg-[#FFB347]/15 border border-[#FFB347]/40' : 'bg-white/[0.06]'
                      }`}
                    >
                      <BadgeIcon glyph={badge.glyph} unlocked={badge.unlocked} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#F5F5F7] truncate">{badge.title}</p>
                      <p className="text-[11px] font-mono-tabular text-[#A0A0AA]">
                        {badge.unlocked ? 'Unlocked' : `${badge.current} / ${badge.target}`}
                      </p>
                    </div>
                  </div>
                  {badge.unlocked ? (
                    <button
                      type="button"
                      onClick={() => setShareBadge(badge)}
                      aria-label={`Share ${badge.title} badge`}
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-[#FFB347] hover:bg-white/10 shrink-0"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-[#707078] shrink-0 mt-1" />
                  )}
                </div>

                <p className="text-xs text-[#B5B5C0] leading-relaxed">{badge.description}</p>

                {!badge.unlocked && (
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-white/45 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-28 rounded-2xl aurix-skeleton" />
          ))}
        </div>
      )}

      <BadgeShareSheet
        badge={shareBadge}
        displayName={user.displayName}
        streakDays={summary?.streakDays ?? 0}
        qualifiedPlays={summary?.qualifiedPlays ?? 0}
        onClose={() => setShareBadge(null)}
      />
    </section>
  );
};
