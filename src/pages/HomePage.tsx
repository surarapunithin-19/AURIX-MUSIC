import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  Compass,
  Film,
  Heart,
  History,
  ListMusic,
  ListPlus,
  Play,
  Radio,
  RotateCw,
  Search,
  Shuffle,
  Sparkles,
  TrendingUp,
  UserCheck,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { useAurixStore } from '../store/useAurixStore';
import type { FilmIndustry, Track } from '../types/aurix';
import {
  formatDuration,
  isPlayableYouTubeTrack,
  isResolvableCatalogTrack,
} from '../utils/audioSync';
import { INDUSTRY_OPTIONS } from '../utils/industryTrending';
import { groupBhaaiByMovie, sortBhaaiTracks, type BhaaiMovieGroup } from '../utils/bhaai';
import { groupBobByMovie, sortBobTracks, type BobMovieGroup } from '../utils/bob';
import { groupRebelwoodByMovie, sortRebelwoodTracks } from '../utils/rebelwood';
import {
  buildTasteProfile,
  dedupeRecentHistory,
  TASTE_ARTIST_OPTIONS,
} from '../utils/tasteEngine';
import { Artwork } from '../components/common/Artwork';
import { FriendsActivitySection } from '../components/home/FriendsActivitySection';
import { SongOfTheDayCard } from '../components/home/SongOfTheDayCard';
import { NotInterestedSheet } from '../components/music/NotInterestedSheet';
import { TrackRow } from '../components/music/TrackRow';

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function formatIndustryLabel(industry?: FilmIndustry): string | undefined {
  switch (industry) {
    case 'tollywood':
      return 'Tollywood';
    case 'bollywood':
      return 'Bollywood';
    case 'kollywood':
      return 'Kollywood';
    case 'sandalwood':
      return 'Sandalwood';
    default:
      return undefined;
  }
}

export const HomePage: React.FC = () => {
  const {
    user,
    tracks,
    featuredPicks,
    jamRooms,
    favourites,
    listeningHistory,
    guestHistory,
    homeFeed,
    sectionStatus,
    trendingIndustry,
    setTrendingIndustry,
    rebelwoodSort,
    setRebelwoodSort,
    rebelwoodView,
    setRebelwoodView,
    rebelwoodIncludeBgm,
    setRebelwoodIncludeBgm,
    bhaaiSort,
    setBhaaiSort,
    bhaaiView,
    setBhaaiView,
    bhaaiIncludeBgm,
    setBhaaiIncludeBgm,
    bobSort,
    setBobSort,
    bobView,
    setBobView,
    bobIncludeBgm,
    setBobIncludeBgm,
    tastePrefs,
    saveTastePreferences,
    markNotInterested,
    fetchSuggestionsSection,
    retryHomeSection,
    toggleFavourite,
    mergeCatalogTracks,
    openArtist,
    setNav,
    pushToast,
  } = useAurixStore();
  const { currentTrack, queue, currentIndex, lastPlayedTrack, playTrack, addToQueue } = usePlayer();

  const [pickedArtists, setPickedArtists] = useState<string[]>(tastePrefs.preferredArtists || []);
  const [savingTaste, setSavingTaste] = useState(false);
  const [notInterestedTarget, setNotInterestedTarget] = useState<Track | null>(null);
  const cardHoldTimerRef = useRef<number | null>(null);
  const cardStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const chipRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const activeChip = chipRefs.current[trendingIndustry];
    if (activeChip && typeof activeChip.scrollIntoView === 'function') {
      activeChip.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [trendingIndustry]);
  const suppressCardClickRef = useRef(false);

  const trackMap = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of tracks) {
      if (isResolvableCatalogTrack(t)) map.set(t.id, t);
    }
    if (homeFeed) {
      for (const item of homeFeed.madeForYou) {
        if (isResolvableCatalogTrack(item.track)) map.set(item.track.id, item.track);
      }
      for (const t of homeFeed.trendingIndia) {
        if (isResolvableCatalogTrack(t)) map.set(t.id, t);
      }
    }
    return map;
  }, [tracks, homeFeed]);

  const activeHistory = user ? listeningHistory : guestHistory;

  const recentPlayed = useMemo(
    () => dedupeRecentHistory(activeHistory, trackMap, { limit: 8 }),
    [activeHistory, trackMap]
  );

  const localTaste = useMemo(
    () =>
      buildTasteProfile({
        history: activeHistory,
        likedTrackIds: favourites,
        catalogTracks: Array.from(trackMap.values()),
        preferredArtists: user?.preferredArtists ?? tastePrefs.preferredArtists,
      }),
    [activeHistory, favourites, trackMap, user, tastePrefs]
  );

  const hasAnyHistory = Boolean(
    homeFeed?.hasHistory ||
      localTaste.hasHistory ||
      recentPlayed.length > 0 ||
      favourites.length > 0
  );

  const onboardingCompleted = Boolean(
    user?.tasteOnboardingCompleted || tastePrefs.onboardingCompleted
  );

  const showTasteOnboarding = !hasAnyHistory && !onboardingCompleted;

  // Continue listening / Play next: remaining queue tracks when playing, or lastPlayedTrack resume
  const upcomingQueue = useMemo(() => {
    if (!currentTrack || queue.length === 0) return [] as Track[];
    const idx = currentIndex >= 0 ? currentIndex : 0;
    return queue.slice(idx + 1).filter(isResolvableCatalogTrack).slice(0, 5);
  }, [currentTrack, queue, currentIndex]);

  const resumeTrack = useMemo(() => {
    if (currentTrack) return null;
    if (lastPlayedTrack && isPlayableYouTubeTrack(lastPlayedTrack)) return lastPlayedTrack;
    return null;
  }, [currentTrack, lastPlayedTrack]);

  const madeForYou = homeFeed?.madeForYou ?? [];
  const trendingIndia = useMemo(() => {
    const raw = homeFeed?.trendingIndia ?? [];
    const seen = new Set<string>();
    return raw.filter((t) => {
      if (!t?.id || seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    });
  }, [homeFeed?.trendingIndia]);
  const isRebelwoodActive = trendingIndustry === 'rebelwood';
  const isBhaaiActive = trendingIndustry === 'bhaai';
  const isBobActive = trendingIndustry === 'bob';
  const isActorFilterActive = isRebelwoodActive || isBhaaiActive || isBobActive;
  const activeActorSort = isBobActive ? bobSort : isBhaaiActive ? bhaaiSort : rebelwoodSort;
  const activeActorView = isBobActive ? bobView : isBhaaiActive ? bhaaiView : rebelwoodView;
  const activeActorIncludeBgm = isBobActive
    ? bobIncludeBgm
    : isBhaaiActive
      ? bhaaiIncludeBgm
      : rebelwoodIncludeBgm;
  const setActiveActorSort = isBobActive ? setBobSort : isBhaaiActive ? setBhaaiSort : setRebelwoodSort;
  const setActiveActorView = isBobActive ? setBobView : isBhaaiActive ? setBhaaiView : setRebelwoodView;
  const setActiveActorIncludeBgm = isBobActive
    ? setBobIncludeBgm
    : isBhaaiActive
      ? setBhaaiIncludeBgm
      : setRebelwoodIncludeBgm;
  const actorPrefix = isBobActive ? 'bob' : isBhaaiActive ? 'bhaai' : 'rebelwood';

  const displayedTrendingTracks = useMemo(() => {
    if (isRebelwoodActive) {
      const base = rebelwoodIncludeBgm
        ? trendingIndia
        : trendingIndia.filter((t) => !t.isBgm);
      return sortRebelwoodTracks(base, rebelwoodSort);
    }
    if (isBhaaiActive) {
      const base = bhaaiIncludeBgm
        ? trendingIndia
        : trendingIndia.filter((t) => !t.isBgm);
      return sortBhaaiTracks(base, bhaaiSort);
    }
    if (isBobActive) {
      const base = bobIncludeBgm
        ? trendingIndia
        : trendingIndia.filter((t) => !t.isBgm);
      return sortBobTracks(base, bobSort);
    }
    return trendingIndia;
  }, [
    isRebelwoodActive,
    isBhaaiActive,
    isBobActive,
    trendingIndia,
    rebelwoodIncludeBgm,
    rebelwoodSort,
    bhaaiIncludeBgm,
    bhaaiSort,
    bobIncludeBgm,
    bobSort,
  ]);
  const actorMovieGroups = useMemo<Array<BhaaiMovieGroup | BobMovieGroup>>(() => {
    if (isRebelwoodActive && rebelwoodView === 'by-movie') {
      return groupRebelwoodByMovie(displayedTrendingTracks, rebelwoodSort);
    }
    if (isBhaaiActive && bhaaiView === 'by-movie') {
      return groupBhaaiByMovie(displayedTrendingTracks, bhaaiSort);
    }
    if (isBobActive && bobView === 'by-movie') {
      return groupBobByMovie(displayedTrendingTracks, bobSort);
    }
    return [];
  }, [
    isRebelwoodActive,
    isBhaaiActive,
    isBobActive,
    rebelwoodView,
    bhaaiView,
    bobView,
    displayedTrendingTracks,
    rebelwoodSort,
    bhaaiSort,
    bobSort,
  ]);
  const activeIndustryOption =
    INDUSTRY_OPTIONS.find((opt) => opt.id === trendingIndustry) ?? INDUSTRY_OPTIONS[0];
  const topArtists = useMemo(() => {
    const raw =
      (homeFeed?.topArtists && homeFeed.topArtists.length > 0
        ? homeFeed.topArtists
        : localTaste.topArtistsByPlays) ?? [];
    const seen = new Set<string>();
    return raw.filter((artist) => {
      const key = artist.artistId || artist.artistName;
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [homeFeed?.topArtists, localTaste.topArtistsByPlays]);

  const clearCardHold = () => {
    if (cardHoldTimerRef.current !== null) {
      window.clearTimeout(cardHoldTimerRef.current);
      cardHoldTimerRef.current = null;
    }
  };

  const toggleArtistChoice = (artist: string) => {
    setPickedArtists((prev) =>
      prev.includes(artist) ? prev.filter((item) => item !== artist) : [...prev, artist]
    );
  };

  const handleSaveTaste = async (skip = false) => {
    setSavingTaste(true);
    try {
      await saveTastePreferences({
        preferredArtists: pickedArtists,
        skip,
      });
    } finally {
      setSavingTaste(false);
    }
  };

  return (
    <div className="space-y-10 pb-8">
      {/* Compact Liquid Glass Header */}
      <section className="relative overflow-hidden liquid-glass-floating rounded-[28px] sm:rounded-[32px] p-5 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
        {currentTrack?.coverUrl && (
          <>
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-cover bg-center opacity-25 scale-110 blur-2xl pointer-events-none"
              style={{ backgroundImage: `url(${currentTrack.coverUrl})` }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-r from-[#09090B]/92 via-[#09090B]/75 to-[#09090B]/45 pointer-events-none"
            />
          </>
        )}

        <div className="relative z-10 max-w-xl">
          <p className="text-xs sm:text-sm text-[#C8C8CE] tracking-wide">
            {getTimeGreeting()}
            {user ? `, ${user.displayName}` : ''} · AURIX
          </p>
          <h1 className="mt-1.5 text-2xl sm:text-4xl font-semibold text-[#F5F5F7] leading-tight text-balance">
            Your Private Listening Space
          </h1>
          <p className="mt-2 text-xs sm:text-sm text-[#B8B8C0] leading-relaxed">
            {currentTrack
              ? `Now playing "${currentTrack.title}" by ${currentTrack.artistName}.`
              : 'Personalized streams shaped by what you listen to, skip, and save.'}
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setNav('search')}
            className="glass-tap min-h-[44px] flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs sm:text-sm font-semibold hover:bg-white transition-colors shadow-lg whitespace-nowrap"
          >
            <Search className="w-4 h-4" />
            <span>Search Music</span>
          </button>
          <button
            type="button"
            onClick={() => setNav('discover-ai')}
            className="glass-tap min-h-[44px] flex items-center gap-2 px-4 py-2.5 rounded-full liquid-glass-pill text-xs sm:text-sm font-medium text-[#F5F5F7] hover:bg-white/[0.16] transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" />
            <span>Discover AI</span>
          </button>
          <button
            type="button"
            onClick={() => setNav('jam')}
            className="glass-tap min-h-[44px] flex items-center gap-2 px-4 py-2.5 rounded-full liquid-glass-pill text-xs sm:text-sm font-medium text-[#F5F5F7] hover:bg-white/[0.16] transition-colors whitespace-nowrap"
          >
            <Radio className="w-4 h-4" />
            <span>Jam Rooms</span>
          </button>
        </div>
      </section>

      {/* Song of the Day */}
      <SongOfTheDayCard />

      {/* Featured Picks (curated pins) */}
      {featuredPicks.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          aria-labelledby="featured-picks-heading"
          data-testid="featured-picks-section"
          className="space-y-3"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#FFB347]" />
            <h2 id="featured-picks-heading" className="text-lg font-semibold text-[#F5F5F7]">
              Featured picks
            </h2>
          </div>
          <div className="liquid-glass rounded-[24px] p-2 divide-y divide-white/[0.06]">
            {featuredPicks.map((track, idx) => (
              <TrackRow
                key={`featured-${track.id}`}
                track={track}
                index={idx}
                queueContext={featuredPicks}
                subtitleExtra={formatIndustryLabel(track.industry) || track.albumTitle}
              />
            ))}
          </div>
        </motion.section>
      )}

      {/* Live Friends Activity (signed-in listeners) */}
      {user && (
        <FriendsActivitySection compact onSeeAll={() => setNav('friends')} />
      )}

      {/* Taste Onboarding Picker (Artists only, shown when user has no history & hasn't completed/skipped) */}
      {showTasteOnboarding && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          aria-labelledby="pick-taste-heading"
          data-testid="taste-onboarding-card"
          className="liquid-glass-elevated rounded-[28px] p-5 sm:p-7 space-y-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 id="pick-taste-heading" className="text-lg font-semibold text-[#F5F5F7]">
                Pick your taste
              </h2>
              <p className="text-xs sm:text-sm text-[#A8A8B2] mt-1">
                Select artists you enjoy to tune your initial Made for you mix.
              </p>
            </div>
            <button
              type="button"
              disabled={savingTaste}
              onClick={() => void handleSaveTaste(true)}
              className="glass-tap shrink-0 min-h-[40px] px-3.5 py-1.5 rounded-full text-xs text-[#A8A8B2] hover:text-[#F5F5F7] hover:bg-white/10 transition-colors"
            >
              Skip
            </button>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[#D4D4DC]">Artists</p>
            <div className="flex flex-wrap gap-2">
              {TASTE_ARTIST_OPTIONS.map((artist) => {
                const selected = pickedArtists.includes(artist);
                return (
                  <button
                    key={artist}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleArtistChoice(artist)}
                    className={`glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium transition-all ${
                      selected
                        ? 'bg-[#F5F5F7] text-[#08080A] shadow-sm'
                        : 'liquid-glass-pill text-[#D0D0D8] hover:text-white'
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5" />}
                    <span>{artist}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={savingTaste || pickedArtists.length === 0}
              onClick={() => void handleSaveTaste(false)}
              className="glass-tap min-h-[44px] px-5 py-2.5 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white disabled:opacity-40 transition-colors"
            >
              {savingTaste ? 'Saving…' : 'Save preferences'}
            </button>
          </div>
        </motion.section>
      )}

      {/* Continue Listening / Play Next (only rendered when queue next or resume exists) */}
      {(upcomingQueue.length > 0 || resumeTrack) && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          aria-labelledby="continue-listening-heading"
          className="space-y-3"
        >
          <div className="flex items-baseline justify-between">
            <h2
              id="continue-listening-heading"
              className="text-lg font-semibold text-[#F5F5F7]"
            >
              Continue listening / Play next
            </h2>
            {upcomingQueue.length > 0 && (
              <span className="text-xs font-mono-tabular text-[#787882]">
                {upcomingQueue.length} in queue
              </span>
            )}
          </div>

          {upcomingQueue.length > 0 ? (
            <div className="liquid-glass rounded-[24px] p-2 divide-y divide-white/[0.06]">
              {upcomingQueue.map((track, idx) => (
                <TrackRow
                  key={`${track.id}-${idx}`}
                  track={track}
                  index={idx}
                  queueContext={upcomingQueue}
                  subtitleExtra={formatIndustryLabel(track.industry) || track.albumTitle}
                />
              ))}
            </div>
          ) : resumeTrack ? (
            <div className="liquid-glass rounded-[24px] p-3.5 sm:p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <Artwork
                  src={resumeTrack.coverUrl}
                  alt={resumeTrack.title}
                  className="w-14 h-14 shrink-0"
                  rounded="xl"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#A8A8B2]">Resume last track</p>
                  <p className="text-sm sm:text-base font-semibold text-[#F5F5F7] truncate">
                    {resumeTrack.title}
                  </p>
                  <p className="text-xs text-[#A0A0AA] truncate">
                    {resumeTrack.artistName} · {formatDuration(resumeTrack.durationSeconds)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  mergeCatalogTracks([resumeTrack]);
                  playTrack(resumeTrack, [resumeTrack]);
                }}
                className="glass-tap min-h-[44px] flex items-center gap-2 px-4 py-2 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Resume</span>
              </button>
            </div>
          ) : null}
        </motion.section>
      )}

      {/* Recently Played (only shown when non-empty) */}
      {recentPlayed.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24 }}
          aria-labelledby="recently-played-heading"
          className="space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#A8A8B2]" />
              <h2 id="recently-played-heading" className="text-lg font-semibold text-[#F5F5F7]">
                Recently played
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setNav('library')}
              className="text-xs text-[#A8A8B2] hover:text-[#F5F5F7]"
            >
              View Library
            </button>
          </div>

          <div className="liquid-glass rounded-[24px] p-2 divide-y divide-white/[0.06]">
            {recentPlayed.map(({ track }, idx) => (
              <TrackRow
                key={`${track.id}-${idx}`}
                track={track}
                index={idx}
                queueContext={recentPlayed.map((r) => r.track)}
                subtitleExtra={formatIndustryLabel(track.industry) || track.albumTitle}
                actionBadgeLabel="Play again"
              />
            ))}
          </div>
        </motion.section>
      )}

      {/* Made For You — independent loading, cached instant render, or 8s timeout Retry */}
      {madeForYou.length === 0 && sectionStatus.madeForYou.status === 'loading' && (
        <section
          aria-label="Loading Made for you"
          data-testid="made-for-you-skeleton"
          className="space-y-4"
        >
          <div className="h-6 w-44 rounded-lg aurix-skeleton" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="liquid-glass rounded-[24px] p-3.5 flex items-center gap-3.5"
              >
                <div className="w-16 h-16 rounded-xl aurix-skeleton shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-3/5 rounded aurix-skeleton" />
                  <div className="h-3 w-2/5 rounded aurix-skeleton" />
                  <div className="h-3 w-4/5 rounded aurix-skeleton" />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {madeForYou.length === 0 &&
        (sectionStatus.madeForYou.status === 'timeout' ||
          sectionStatus.madeForYou.status === 'error') && (
          <section
            aria-labelledby="made-for-you-retry-heading"
            data-testid="made-for-you-error"
            className="liquid-glass rounded-[24px] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#F5F5F7]" />
                <h2 id="made-for-you-retry-heading" className="text-base font-semibold text-[#F5F5F7]">
                  Made for you
                </h2>
              </div>
              <p className="mt-1 text-xs sm:text-sm text-[#B8B8C2]">
                {sectionStatus.madeForYou.status === 'timeout'
                  ? 'Suggestions took too long to load.'
                  : sectionStatus.madeForYou.error || 'Could not load personalized picks.'}
              </p>
            </div>
            <button
              type="button"
              data-testid="retry-section-madeForYou"
              onClick={() => void retryHomeSection('madeForYou')}
              className="glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white transition-colors shrink-0"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </section>
        )}

      {/* Made For You (only shown when non-empty) */}
      {madeForYou.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          aria-labelledby="made-for-you-heading"
          className="space-y-3"
        >
          <div className="flex items-baseline justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#F5F5F7]" />
              <h2 id="made-for-you-heading" className="text-lg font-semibold text-[#F5F5F7]">
                Made for you
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void fetchSuggestionsSection(true)}
              className="text-xs text-[#A8A8B2] hover:text-[#F5F5F7]"
            >
              Refresh mix
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {madeForYou.map((item, idx) => {
              const t = item.track;
              const liked = favourites.includes(t.id);
              const madeQueue = madeForYou.map((m) => m.track);
              return (
                <motion.div
                  key={t.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, delay: Math.min(idx * 0.03, 0.24) }}
                  onPointerDown={(e) => {
                    if (e.pointerType === 'mouse' && e.button !== 0) return;
                    clearCardHold();
                    cardStartPosRef.current = { x: e.clientX, y: e.clientY };
                    cardHoldTimerRef.current = window.setTimeout(() => {
                      suppressCardClickRef.current = true;
                      setNotInterestedTarget(t);
                      window.setTimeout(() => {
                        suppressCardClickRef.current = false;
                      }, 400);
                    }, 550);
                  }}
                  onPointerMove={(e) => {
                    if (!cardStartPosRef.current || cardHoldTimerRef.current === null) return;
                    const dist = Math.hypot(
                      e.clientX - cardStartPosRef.current.x,
                      e.clientY - cardStartPosRef.current.y
                    );
                    if (dist > 8) {
                      clearCardHold();
                    }
                  }}
                  onPointerUp={clearCardHold}
                  onPointerCancel={clearCardHold}
                  onClickCapture={(e) => {
                    if (suppressCardClickRef.current) {
                      e.preventDefault();
                      e.stopPropagation();
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    clearCardHold();
                    setNotInterestedTarget(t);
                  }}
                  className="group liquid-glass rounded-[24px] p-3 flex items-center gap-3.5 hover:border-white/25 transition-colors select-none sm:select-auto"
                >
                  <button
                    type="button"
                    onClick={() => {
                      mergeCatalogTracks(madeQueue);
                      playTrack(t, madeQueue);
                    }}
                    aria-label={`Play ${t.title}`}
                    className="glass-tap relative w-16 h-16 shrink-0 rounded-xl overflow-hidden"
                  >
                    <Artwork src={t.coverUrl} alt={t.title} className="w-16 h-16" rounded="xl" />
                    <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                      <Play className="w-5 h-5 text-white fill-white ml-0.5" />
                    </span>
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        mergeCatalogTracks(madeQueue);
                        playTrack(t, madeQueue);
                      }}
                      className="block text-left text-sm font-semibold text-[#F5F5F7] truncate max-w-full hover:underline"
                    >
                      {t.title}
                    </button>
                    <p className="text-xs text-[#B8B8C2] truncate">
                      {t.artistName} · {formatDuration(t.durationSeconds)}
                    </p>
                    <p className="text-[11px] text-[#8E8E98] truncate mt-0.5">{item.reason}</p>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        mergeCatalogTracks([t]);
                        void toggleFavourite(t.id, t);
                      }}
                      aria-label={liked ? `Unlike ${t.title}` : `Like ${t.title}`}
                      className="glass-tap w-11 h-11 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl text-[#A8A8B2] hover:text-white"
                    >
                      <Heart className={`w-4 h-4 ${liked ? 'fill-[#F5F5F7] text-[#F5F5F7]' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        mergeCatalogTracks([t]);
                        addToQueue(t);
                        pushToast(`Queued "${t.title}"`);
                      }}
                      aria-label={`Queue ${t.title}`}
                      className="glass-tap w-11 h-11 sm:w-9 sm:h-9 flex items-center justify-center rounded-xl text-[#A8A8B2] hover:text-white"
                    >
                      <ListPlus className="w-4 h-4" />
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </motion.section>
      )}

      {/* Your Top Artists (only shown when real play counts exist) */}
      {topArtists.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          aria-labelledby="top-artists-heading"
          className="space-y-3"
        >
          <div className="flex items-baseline justify-between">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#A8A8B2]" />
              <h2 id="top-artists-heading" className="text-lg font-semibold text-[#F5F5F7]">
                Your top artists
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setNav('artists')}
              className="text-xs text-[#A8A8B2] hover:text-[#F5F5F7]"
            >
              Browse Artists
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            {topArtists.map((artist) => (
              <button
                key={artist.artistId || artist.artistName}
                type="button"
                onClick={() =>
                  openArtist(artist.artistId || `yt-art-${artist.artistName.toLowerCase()}`, {
                    id: artist.artistId || `yt-art-${artist.artistName.toLowerCase()}`,
                    name: artist.artistName,
                    slug: artist.artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
                    bio: `${artist.artistName} on AURIX`,
                    region: 'India',
                    genres: [formatIndustryLabel(artist.topIndustry) || 'Indian Music'],
                    industries: artist.topIndustry ? [artist.topIndustry] : undefined,
                    avatarUrl: artist.avatarUrl,
                    verified: true,
                    monthlyListeners: 0,
                    followerCount: 0,
                  })
                }
                className="glass-tap liquid-glass rounded-[24px] p-3.5 text-center flex flex-col items-center hover:-translate-y-0.5 hover:border-white/25 transition-all"
              >
                <Artwork
                  src={artist.avatarUrl}
                  alt={artist.artistName}
                  className="w-16 h-16 sm:w-20 sm:h-20 mb-2.5 ring-1 ring-white/15"
                  rounded="full"
                />
                <p className="text-xs sm:text-sm font-medium text-[#F5F5F7] truncate max-w-full">
                  {artist.artistName}
                </p>
                <p className="text-[11px] font-mono-tabular text-[#8E8E98] mt-0.5">
                  {artist.qualifiedPlayCount}{' '}
                  {artist.qualifiedPlayCount === 1 ? 'play' : 'plays'}
                </p>
              </button>
            ))}
          </div>
        </motion.section>
      )}

      {/* Trending Section (All, Tollywood, Bollywood, Kollywood, Sandalwood, Rebelwood, bhAAi, Bob) */}
      {(trendingIndia.length > 0 ||
        isRebelwoodActive ||
        isBhaaiActive ||
        isBobActive ||
        sectionStatus.trending.status === 'loading' ||
        sectionStatus.trending.status === 'timeout' ||
        sectionStatus.trending.status === 'error' ||
        homeFeed?.quotaLimited) && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26 }}
          aria-labelledby="trending-india-heading"
          data-testid="trending-industry-section"
          className="space-y-3"
        >
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#F5F5F7]" />
              <h2 id="trending-india-heading" className="text-lg font-semibold text-[#F5F5F7]">
                {activeIndustryOption.sectionTitle}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setNav('explore')}
              className="text-xs text-[#A8A8B2] hover:text-[#F5F5F7] flex items-center gap-1"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Explore All</span>
            </button>
          </div>

          <div
            role="group"
            aria-label="Filter trending by film industry"
            className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {INDUSTRY_OPTIONS.map((opt) => {
              const active = trendingIndustry === opt.id;
              return (
                <button
                  key={opt.id}
                  ref={(el) => {
                    chipRefs.current[opt.id] = el;
                  }}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTrendingIndustry(opt.id)}
                  className={`glass-tap min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-all ${
                    active
                      ? 'bg-[#F5F5F7] text-[#08080A] shadow-sm'
                      : 'liquid-glass-pill text-[#C8C8D2] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {isActorFilterActive && (
            <div
              data-testid={`${actorPrefix}-controls`}
              className="flex flex-wrap items-center justify-between gap-2 pt-0.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                {/* Sort control */}
                <div
                  role="group"
                  aria-label={
                    isBobActive
                      ? 'Sort Bob songs'
                      : isBhaaiActive
                        ? 'Sort bhAAi songs'
                        : 'Sort Rebelwood songs'
                  }
                  className="inline-flex items-center p-0.5 rounded-xl bg-white/[0.06] border border-white/[0.1]"
                >
                  <button
                    type="button"
                    aria-pressed={activeActorSort === 'latest'}
                    data-testid={`${actorPrefix}-sort-latest`}
                    onClick={() => setActiveActorSort('latest')}
                    className={`min-h-[34px] px-2.5 py-1 rounded-[10px] text-xs font-medium transition-colors whitespace-nowrap ${
                      activeActorSort === 'latest'
                        ? 'bg-[#F5F5F7] text-[#08080A]'
                        : 'text-[#C8C8D2] hover:text-white'
                    }`}
                  >
                    Latest movies
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeActorSort === 'popular'}
                    data-testid={`${actorPrefix}-sort-popular`}
                    onClick={() => setActiveActorSort('popular')}
                    className={`min-h-[34px] px-2.5 py-1 rounded-[10px] text-xs font-medium transition-colors whitespace-nowrap ${
                      activeActorSort === 'popular'
                        ? 'bg-[#F5F5F7] text-[#08080A]'
                        : 'text-[#C8C8D2] hover:text-white'
                    }`}
                  >
                    Most popular
                  </button>
                </div>

                {/* View control */}
                <div
                  role="group"
                  aria-label={
                    isBobActive
                      ? 'Bob view mode'
                      : isBhaaiActive
                        ? 'bhAAi view mode'
                        : 'Rebelwood view mode'
                  }
                  className="inline-flex items-center p-0.5 rounded-xl bg-white/[0.06] border border-white/[0.1]"
                >
                  <button
                    type="button"
                    aria-pressed={activeActorView === 'list'}
                    data-testid={`${actorPrefix}-view-list`}
                    onClick={() => setActiveActorView('list')}
                    className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] text-xs font-medium transition-colors whitespace-nowrap ${
                      activeActorView === 'list'
                        ? 'bg-[#F5F5F7] text-[#08080A]'
                        : 'text-[#C8C8D2] hover:text-white'
                    }`}
                  >
                    <ListMusic className="w-3.5 h-3.5" />
                    <span>Songs</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeActorView === 'by-movie'}
                    data-testid={`${actorPrefix}-view-by-movie`}
                    onClick={() => setActiveActorView('by-movie')}
                    className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] text-xs font-medium transition-colors whitespace-nowrap ${
                      activeActorView === 'by-movie'
                        ? 'bg-[#F5F5F7] text-[#08080A]'
                        : 'text-[#C8C8D2] hover:text-white'
                    }`}
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>By movie</span>
                  </button>
                </div>
              </div>

              {/* Include BGM toggle */}
              <button
                type="button"
                role="switch"
                aria-checked={activeActorIncludeBgm}
                data-testid={`${actorPrefix}-include-bgm`}
                onClick={() => setActiveActorIncludeBgm(!activeActorIncludeBgm)}
                className={`glass-tap min-h-[36px] inline-flex items-center gap-2 px-3 py-1 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                  activeActorIncludeBgm
                    ? 'bg-[#F5F5F7] text-[#08080A] border-transparent'
                    : 'bg-white/[0.06] text-[#C8C8D2] border-white/[0.1] hover:text-white'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full ${
                    activeActorIncludeBgm ? 'bg-[#08080A]' : 'bg-[#8E8E98]'
                  }`}
                />
                <span>Include BGM</span>
              </button>
            </div>
          )}

          {homeFeed?.quotaLimited &&
            homeFeed.notice &&
            !isRebelwoodActive &&
            !isBhaaiActive &&
            !isBobActive && (
            <div
              role="status"
              data-testid="home-quota-notice"
              className="liquid-glass rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs text-[#C8C8D2]"
            >
              <AlertCircle className="w-4 h-4 text-[#A8A8B2] shrink-0" />
              <span>{homeFeed.notice}</span>
            </div>
          )}

          {sectionStatus.trending.status === 'loading' && displayedTrendingTracks.length === 0 ? (
            <div
              data-testid="trending-skeleton"
              className="liquid-glass rounded-[24px] p-3 space-y-2.5"
            >
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-14 rounded-xl aurix-skeleton" />
              ))}
            </div>
          ) : displayedTrendingTracks.length === 0 &&
            (sectionStatus.trending.status === 'timeout' ||
              sectionStatus.trending.status === 'error') ? (
            <div
              data-testid="trending-error"
              className="liquid-glass rounded-[24px] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3"
            >
              <p className="text-xs sm:text-sm text-[#B8B8C2]">
                {sectionStatus.trending.status === 'timeout'
                  ? 'Trending songs took too long to load.'
                  : sectionStatus.trending.error || 'Could not load trending songs.'}
              </p>
              <button
                type="button"
                data-testid="retry-section-trending"
                onClick={() => void retryHomeSection('trending')}
                className="glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white transition-colors shrink-0"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : isActorFilterActive && activeActorView === 'by-movie' && actorMovieGroups.length > 0 ? (
            <div data-testid={`${actorPrefix}-by-movie-list`} className="space-y-4">
              {actorMovieGroups.map((group) => {
                const handlePlayMovieAll = () => {
                  if (group.tracks.length === 0) return;
                  mergeCatalogTracks(group.tracks);
                  playTrack(group.tracks[0], group.tracks);
                };
                const handleShuffleMovie = () => {
                  if (group.tracks.length === 0) return;
                  const copy = [...group.tracks];
                  for (let i = copy.length - 1; i > 0; i -= 1) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [copy[i], copy[j]] = [copy[j], copy[i]];
                  }
                  mergeCatalogTracks(copy);
                  playTrack(copy[0], copy);
                };
                return (
                  <div
                    key={`${group.movieTitle}-${group.movieYear}`}
                    data-testid={`${actorPrefix}-movie-card`}
                    className="liquid-glass rounded-[24px] p-3.5 sm:p-4 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <Artwork
                          src={group.posterUrl}
                          alt={`${group.movieTitle} poster`}
                          className="w-16 h-16 sm:w-20 sm:h-20 shrink-0 ring-1 ring-white/15"
                          rounded="xl"
                        />
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-[#F5F5F7] truncate">
                            {group.movieTitle}
                          </h3>
                          <p className="text-xs text-[#A8A8B2] mt-0.5 truncate">
                            {group.movieYear > 0 ? `${group.movieYear} · ` : ''}
                            {(isBhaaiActive || isBobActive) && group.composer
                              ? `Music: ${group.composer} · `
                              : ''}
                            {group.tracks.length} {group.tracks.length === 1 ? 'song' : 'songs'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handlePlayMovieAll}
                          className="glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white transition-colors whitespace-nowrap"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Play all</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleShuffleMovie}
                          className="glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full liquid-glass-pill text-xs font-medium text-[#F5F5F7] hover:bg-white/15 transition-colors whitespace-nowrap"
                        >
                          <Shuffle className="w-3.5 h-3.5" />
                          <span>Shuffle</span>
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-white/[0.06] border-t border-white/[0.08] pt-1">
                      {group.tracks.map((track, idx) => (
                        <TrackRow
                          key={track.id}
                          track={track}
                          index={idx}
                          queueContext={group.tracks}
                          subtitleExtra={
                            isBhaaiActive || isBobActive
                              ? [
                                  track.composer ? `Music: ${track.composer}` : null,
                                  group.movieYear > 0 ? String(group.movieYear) : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || undefined
                              : group.movieYear > 0
                                ? String(group.movieYear)
                                : undefined
                          }
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : displayedTrendingTracks.length > 0 ? (
            <div className="liquid-glass rounded-[24px] p-2 divide-y divide-white/[0.06]">
              {displayedTrendingTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  queueContext={displayedTrendingTracks}
                  subtitleExtra={
                    isRebelwoodActive
                      ? track.movieYear
                        ? `${track.movieTitle || track.albumTitle} · ${track.movieYear}`
                        : track.movieTitle || track.albumTitle
                      : isBhaaiActive || isBobActive
                        ? [
                            track.movieTitle || track.albumTitle,
                            track.composer ? `Music: ${track.composer}` : null,
                            track.movieYear ? String(track.movieYear) : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : formatIndustryLabel(track.industry) || track.albumTitle
                  }
                />
              ))}
            </div>
          ) : isRebelwoodActive || isBhaaiActive || isBobActive ? (
            <div
              data-testid={
                isBobActive ? 'bob-empty' : isBhaaiActive ? 'bhaai-empty' : 'rebelwood-empty'
              }
              className="liquid-glass rounded-[24px] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3"
            >
              <p className="text-xs sm:text-sm text-[#B8B8C2]">
                {isBobActive
                  ? 'No Bob songs are currently available. Try refreshing the list.'
                  : isBhaaiActive
                    ? 'No bhAAi songs are currently available. Try refreshing the list.'
                    : 'No Rebelwood songs are currently available. Try refreshing the list.'}
              </p>
              <button
                type="button"
                onClick={() => void retryHomeSection('trending')}
                className="glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white transition-colors shrink-0"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
            </div>
          ) : null}
        </motion.section>
      )}

      {/* Active Jam Rooms (ONLY shown if there are real live rooms) */}
      {jamRooms.length > 0 && (
        <section aria-labelledby="active-jam-heading" className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 id="active-jam-heading" className="text-lg font-semibold text-[#F5F5F7]">
              Active Jam Rooms
            </h2>
            <button
              type="button"
              onClick={() => setNav('jam')}
              className="text-xs text-[#A8A8B2] hover:text-[#F5F5F7]"
            >
              Open Jam
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {jamRooms.slice(0, 4).map((room) => {
              const activeTrack =
                room.activeTrack || trackMap.get(room.playback.currentTrackId || '');
              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => setNav('jam')}
                  className="glass-tap p-4 rounded-[24px] liquid-glass hover:-translate-y-0.5 hover:border-white/25 transition-all text-left"
                >
                  <div className="flex items-center justify-between text-xs text-[#8E8E98] font-mono-tabular">
                    <span>{room.roomCode}</span>
                    <span>{room.participants.length} listening</span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-[#F5F5F7] truncate">{room.name}</p>
                  <p className="text-xs text-[#A8A8B2] truncate mt-0.5">
                    Host: {room.hostName}
                    {activeTrack ? ` · ${activeTrack.title}` : ''}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <NotInterestedSheet
        track={notInterestedTarget}
        onClose={() => setNotInterestedTarget(null)}
        onDismissSong={(t) => void markNotInterested({ kind: 'track', track: t })}
        onDismissArtist={(t) => void markNotInterested({ kind: 'artist', track: t })}
      />
    </div>
  );
};
