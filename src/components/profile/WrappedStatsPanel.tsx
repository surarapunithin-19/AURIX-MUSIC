import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Clock, Flame, Play, Share2 } from 'lucide-react';
import { aurixApi } from '../../services/api';
import { usePlayer } from '../../context/PlayerContext';
import { useAurixStore } from '../../store/useAurixStore';
import {
  computeListeningStats,
  type ListeningStatsSummary,
  type StatsTimeframe,
} from '../../utils/listeningStats';
import { Artwork } from '../common/Artwork';
import { StatsShareSheet } from './StatsShareSheet';

const TIMEFRAMES: Array<{ id: StatsTimeframe; label: string }> = [
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
  { id: 'all', label: 'All time' },
];

export const WrappedStatsPanel: React.FC = () => {
  const { user, tracks, listeningHistory, mergeCatalogTracks } = useAurixStore();
  const { playTrack } = usePlayer();
  const [timeframe, setTimeframe] = useState<StatsTimeframe>('week');
  const [serverStats, setServerStats] = useState<ListeningStatsSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  const localFallback = useMemo(
    () =>
      computeListeningStats({
        history: listeningHistory,
        catalogTracks: tracks,
        timeframe,
      }),
    [listeningHistory, tracks, timeframe]
  );

  useEffect(() => {
    if (!user) return;
    const ctrl = new AbortController();
    setLoading(true);
    aurixApi
      .fetchWrappedStats(timeframe, ctrl.signal)
      .then((res) => {
        setServerStats(res.stats);
      })
      .catch(() => {
        // Fallback to local computation cleanly
      })
      .finally(() => {
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [user, timeframe, listeningHistory.length]);

  const stats =
    serverStats && serverStats.timeframe === timeframe ? serverStats : localFallback;

  if (!user) return null;

  return (
    <section
      aria-labelledby="wrapped-stats-heading"
      data-testid="wrapped-stats-panel"
      className="liquid-glass-elevated rounded-[28px] p-5 sm:p-6 space-y-5 border border-white/15"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#FFB347]">
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Listening Stats</span>
          </div>
          <h2 id="wrapped-stats-heading" className="text-xl font-semibold text-[#F5F5F7] mt-1">
            Your AURIX Wrapped
          </h2>
        </div>

        <button
          type="button"
          data-testid="share-my-stats-btn"
          onClick={() => setShareOpen(true)}
          className="glass-tap min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs sm:text-sm font-semibold hover:bg-white transition-colors shadow-md"
        >
          <Share2 className="w-4 h-4" />
          <span>Share my stats</span>
        </button>
      </div>

      {/* Timeframe selector */}
      <div
        role="tablist"
        aria-label="Stats timeframe"
        className="grid grid-cols-3 gap-1.5 p-1 rounded-full bg-white/[0.06] border border-white/12 max-w-md"
      >
        {TIMEFRAMES.map((tf) => {
          const active = timeframe === tf.id;
          return (
            <button
              key={tf.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTimeframe(tf.id)}
              className={`min-h-[38px] rounded-full text-xs font-semibold transition-all ${
                active
                  ? 'bg-[#F5F5F7] text-[#08080A]'
                  : 'text-[#C8C8D2] hover:text-white'
              }`}
            >
              {tf.label}
            </button>
          );
        })}
      </div>

      {/* Summary stat cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="liquid-glass rounded-[22px] p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[#9A9AA6]">
            <Clock className="w-3.5 h-3.5" />
            <span>Total minutes</span>
          </div>
          <p className="text-2xl sm:text-3xl font-semibold text-[#F5F5F7] font-mono-tabular">
            {stats.totalMinutes.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#8E8E98]">
            {stats.totalPlays} counted {stats.totalPlays === 1 ? 'play' : 'plays'}
          </p>
        </div>

        <div className="liquid-glass rounded-[22px] p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[#FFB347]">
            <Flame className="w-3.5 h-3.5" />
            <span>Streak</span>
          </div>
          <p className="text-2xl sm:text-3xl font-semibold text-[#F5F5F7] font-mono-tabular">
            {stats.streakDays}d
          </p>
          <p className="text-[11px] text-[#8E8E98]">
            Best: {stats.longestStreakDays} {stats.longestStreakDays === 1 ? 'day' : 'days'}
          </p>
        </div>

        <div className="col-span-2 sm:col-span-1 liquid-glass rounded-[22px] p-4 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-[#9A9AA6]">Top artist</p>
          <p className="text-base sm:text-lg font-semibold text-[#F5F5F7] truncate pt-1">
            {stats.topArtists[0]?.artistName || '—'}
          </p>
          <p className="text-[11px] text-[#8E8E98]">
            {stats.topArtists[0]
              ? `${stats.topArtists[0].playCount} plays · ${stats.topArtists[0].minutesListened} min`
              : 'Plays count after 30s or 50%'}
          </p>
        </div>
      </div>

      {/* Top Songs & Top Artists */}
      {loading && stats.totalPlays === 0 ? (
        <div className="space-y-2">
          <div className="h-12 rounded-2xl aurix-skeleton" />
          <div className="h-12 rounded-2xl aurix-skeleton" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9A9AA6]">
              Top songs
            </h3>
            {stats.topSongs.length === 0 ? (
              <p className="text-xs text-[#8E8E98] liquid-glass rounded-2xl p-4">
                Listen to songs for at least 30 seconds (or half the track) to see your top songs
                here.
              </p>
            ) : (
              <div className="liquid-glass rounded-[22px] p-2 divide-y divide-white/[0.06]">
                {stats.topSongs.slice(0, 5).map((song, idx) => {
                  const playable =
                    song.track || tracks.find((t) => t.id === song.trackId);
                  return (
                    <button
                      key={`${song.trackId}-${idx}`}
                      type="button"
                      disabled={!playable}
                      onClick={() => {
                        if (!playable) return;
                        mergeCatalogTracks([playable]);
                        playTrack(playable, [playable]);
                      }}
                      className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/[0.06] text-left transition-colors disabled:opacity-75"
                    >
                      <span className="w-5 text-center text-xs font-semibold font-mono-tabular text-[#FFB347]">
                        {idx + 1}
                      </span>
                      <Artwork
                        src={song.coverUrl}
                        alt={song.title}
                        className="w-10 h-10 shrink-0"
                        rounded="lg"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#F5F5F7] truncate">{song.title}</p>
                        <p className="text-xs text-[#9A9AA6] truncate">{song.artistName}</p>
                      </div>
                      <span className="text-xs font-mono-tabular text-[#B8B8C4] shrink-0">
                        {song.playCount}x
                      </span>
                      {playable && <Play className="w-3.5 h-3.5 text-[#A8A8B2] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9A9AA6]">
              Top artists
            </h3>
            {stats.topArtists.length === 0 ? (
              <p className="text-xs text-[#8E8E98] liquid-glass rounded-2xl p-4">
                Your most-played artists for this timeframe will show up here.
              </p>
            ) : (
              <div className="liquid-glass rounded-[22px] p-2 divide-y divide-white/[0.06]">
                {stats.topArtists.slice(0, 5).map((artist, idx) => (
                  <div
                    key={`${artist.artistName}-${idx}`}
                    className="flex items-center gap-3 p-2"
                  >
                    <span className="w-5 text-center text-xs font-semibold font-mono-tabular text-[#FFB347]">
                      {idx + 1}
                    </span>
                    <Artwork
                      src={artist.coverUrl}
                      alt={artist.artistName}
                      className="w-10 h-10 shrink-0"
                      rounded="full"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#F5F5F7] truncate">
                        {artist.artistName}
                      </p>
                      <p className="text-xs text-[#9A9AA6]">
                        {artist.minutesListened} min listened
                      </p>
                    </div>
                    <span className="text-xs font-mono-tabular text-[#B8B8C4] shrink-0">
                      {artist.playCount} {artist.playCount === 1 ? 'play' : 'plays'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <StatsShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        stats={stats}
        displayName={user.displayName}
        username={user.username}
      />
    </section>
  );
};
