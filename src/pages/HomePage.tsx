import React, { useMemo, useState } from 'react';
import { ArrowRight, BadgeCheck, Globe, Play, Radio, Shuffle, Sparkles } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { useAurixStore } from '../store/useAurixStore';
import { Artwork } from '../components/common/Artwork';
import { TrackRow } from '../components/music/TrackRow';

const INDIAN_LANGUAGES = [
  'All Languages',
  'Hindi',
  'Telugu',
  'Tamil',
  'Malayalam',
  'Punjabi',
  'Marathi',
  'Bengali',
  'Kannada',
  'Gujarati',
  'Odia',
  'Assamese',
  'Kashmiri & Urdu',
] as const;

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export const HomePage: React.FC = () => {
  const {
    user,
    tracks,
    albums,
    artists,
    playlists,
    jamRooms,
    friends,
    listeningHistory,
    setNav,
    openArtist,
    openPlaylist,
  } = useAurixStore();
  const { currentTrack, isPlaying, playTrack, toggleShuffle } = usePlayer();

  const recentTracks = listeningHistory
    .map((h) => tracks.find((t) => t.id === h.trackId))
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .filter((t, idx, arr) => arr.findIndex((x) => x.id === t.id) === idx)
    .slice(0, 4);

  const [selectedLanguage, setSelectedLanguage] = useState<string>('All Languages');

  const trendingTracks = [...tracks].sort((a, b) => b.playCount - a.playCount).slice(0, 6);
  const indianArtists = useMemo(
    () => artists.filter((a) => a.region.toLowerCase().includes('india') && a.languages && a.languages.length > 0),
    [artists]
  );

  const languageArtists = useMemo(() => {
    if (selectedLanguage === 'All Languages') return indianArtists;
    const target = selectedLanguage.toLowerCase();
    return indianArtists.filter((a) =>
      (a.languages || []).some((l) => target.includes(l.toLowerCase()) || l.toLowerCase().includes(target))
    );
  }, [indianArtists, selectedLanguage]);

  const languageTracks = useMemo(() => {
    const indianOnly = tracks.filter((t) => Boolean(t.language));
    if (selectedLanguage === 'All Languages') {
      // Show one signature track per Indian language first so all 12 languages are immediately playable
      const seen = new Set<string>();
      const diverse: typeof indianOnly = [];
      for (const tr of indianOnly) {
        const lang = tr.language || '';
        if (!seen.has(lang)) {
          seen.add(lang);
          diverse.push(tr);
        }
      }
      return diverse;
    }
    return indianOnly.filter((t) => t.language?.toLowerCase() === selectedLanguage.toLowerCase());
  }, [tracks, selectedLanguage]);

  const handlePlayAll = () => {
    if (tracks.length > 0) playTrack(tracks[0], tracks);
  };

  const handleShufflePlay = () => {
    if (tracks.length === 0) return;
    toggleShuffle();
    const pick = tracks[Math.floor(Math.random() * tracks.length)];
    playTrack(pick, tracks);
  };

  return (
    <div className="space-y-12 pb-8">
      {/* A. Welcome Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 relative overflow-hidden liquid-glass-floating rounded-[32px] p-6 sm:p-9 flex flex-col justify-between min-h-[260px]">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-cover bg-center opacity-35 grayscale scale-105 pointer-events-none"
            style={{
              backgroundImage: `url(${
                currentTrack?.coverUrl || '/src/assets/images/artist_portrait_kaito_1796450257151.jpg'
              })`,
            }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#090909]/92 via-[#090909]/68 to-[#090909]/35 pointer-events-none"
          />

          <div className="relative z-10">
            <p className="text-xs sm:text-sm text-[#D4D4D4] tracking-wide">
              {getTimeGreeting()}
              {user ? `, ${user.displayName}` : ''} · AURIX
            </p>
            <h1 className="mt-2 text-3xl sm:text-5xl font-semibold text-[#F5F5F5] leading-[1.08] text-balance">
              Music
              <br />
              Without Limits.
            </h1>
            <p className="mt-3 text-xs sm:text-sm text-[#C8C8C8] max-w-md leading-relaxed">
              {currentTrack
                ? `${isPlaying ? 'Currently listening to' : 'Paused on'} "${currentTrack.title}" by ${currentTrack.artistName}.`
                : 'Lossless monochrome calm, synchronized Jam Rooms, and curated soundscapes built for uninterrupted listening.'}
            </p>
          </div>

          <div className="relative z-10 mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handlePlayAll}
              className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#F5F5F5] text-[#080808] text-sm font-semibold hover:bg-white transition-all shadow-lg whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-[#080808]" />
              <span>Play your vibe</span>
            </button>
            <button
              type="button"
              onClick={handleShufflePlay}
              className="flex items-center gap-2 px-4 py-2.5 rounded-full liquid-glass-pill text-[#F5F5F5] text-sm font-medium hover:bg-white/[0.2] transition-colors whitespace-nowrap"
            >
              <Shuffle className="w-4 h-4" />
              <span>Shuffle Mix</span>
            </button>
            <button
              type="button"
              onClick={() => setNav('jam')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-full liquid-glass-pill text-[#F5F5F5] text-sm font-medium hover:bg-white/[0.2] transition-colors whitespace-nowrap"
            >
              <Radio className="w-4 h-4" />
              <span>Open Jam Room</span>
            </button>
          </div>
        </div>

        {/* G. AI Discovery Spotlight */}
        <div className="lg:col-span-4 liquid-glass-floating rounded-[32px] p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#C8C8C8]">
              <Sparkles className="w-4 h-4 text-[#F5F5F5]" />
              <span>AURIX Intelligence</span>
            </div>
            <h2 className="mt-3 text-lg font-semibold text-[#F5F5F5]">
              Natural-Language Discovery
            </h2>
            <p className="mt-1.5 text-xs text-[#B8B8B8] leading-relaxed">
              Ask for peaceful instrumental focus, nocturnal minimalism, or smart daily mixes curated strictly from verified streams.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNav('discover-ai')}
            className="mt-6 w-full flex items-center justify-between px-4 py-2.5 rounded-full liquid-glass-pill text-xs font-medium text-[#F5F5F5] hover:bg-white/[0.2] transition-colors"
          >
            <span>Explore AI Curation</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* B. All Indian Languages & Regional Artists */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#A0A0A0]" />
            <h2 className="text-lg font-semibold text-[#F5F5F5]">
              Indian Languages & Artists
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setNav('artists')}
            className="text-xs text-[#A0A0A0] hover:text-[#F5F5F5] whitespace-nowrap"
          >
            Explore All World Artists →
          </button>
        </div>

        {/* Language Selector Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {INDIAN_LANGUAGES.map((lang) => {
            const active = selectedLanguage === lang;
            return (
              <button
                key={lang}
                type="button"
                onClick={() => setSelectedLanguage(lang)}
                className={`glass-tap px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-all ${
                  active
                    ? 'bg-[#F5F5F5] text-[#080808] shadow-sm'
                    : 'liquid-glass-pill text-[#B8B8B8] hover:text-white'
                }`}
              >
                {lang}
              </button>
            );
          })}
        </div>

        {/* Matched Regional Artists */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          {languageArtists.slice(0, 12).map((artist) => {
            const artistTracks = tracks.filter((t) => t.artistId === artist.id);
            return (
              <div
                key={artist.id}
                className="group liquid-glass rounded-[24px] p-3 hover:-translate-y-1 hover:border-white/25 transition-all duration-200 flex flex-col items-center text-center"
              >
                <div className="relative w-16 h-16 sm:w-20 sm:h-20 mb-2">
                  <button
                    type="button"
                    onClick={() => openArtist(artist.id)}
                    aria-label={`Open ${artist.name}`}
                    className="w-full h-full rounded-full overflow-hidden ring-1 ring-white/15 block"
                  >
                    <Artwork
                      src={artist.avatarUrl}
                      alt={artist.name}
                      className="w-full h-full"
                      rounded="full"
                    />
                  </button>
                  {artistTracks[0] && (
                    <button
                      type="button"
                      onClick={() => playTrack(artistTracks[0], artistTracks)}
                      aria-label={`Play ${artist.name}`}
                      className="glass-tap absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#F5F5F5] text-[#080808] flex items-center justify-center opacity-95 md:opacity-0 md:group-hover:opacity-100 transition-opacity shadow-lg"
                    >
                      <Play className="w-3 h-3 fill-[#080808] ml-0.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => openArtist(artist.id)}
                  className="text-xs font-medium text-[#F5F5F5] truncate max-w-full hover:underline inline-flex items-center gap-1"
                >
                  <span className="truncate">{artist.name}</span>
                  {artist.verified && <BadgeCheck className="w-3 h-3 text-[#D4D4D4] shrink-0" />}
                </button>
                <p className="text-[11px] text-[#9A9A9A] truncate max-w-full mt-0.5">
                  {artist.languages?.join(' · ') || artist.genres[0]}
                </p>
              </div>
            );
          })}
        </div>

        {/* Full-Length Songs for Selected Indian Language */}
        {languageTracks.length > 0 && (
          <div className="liquid-glass rounded-[24px] p-2 divide-y divide-white/[0.06]">
            {languageTracks.slice(0, 6).map((tr, idx) => (
              <TrackRow
                key={tr.id}
                track={tr}
                index={idx}
                queueContext={languageTracks}
                subtitleExtra={tr.language ? `${tr.language} · ${tr.genre}` : tr.genre}
              />
            ))}
          </div>
        )}
      </section>

      {/* C. Featured Albums & Releases */}
      <section>
        <div className="flex items-baseline justify-between mb-4">
          <h2 className="text-lg font-semibold text-[#F5F5F5]">Featured Releases</h2>
          <button
            type="button"
            onClick={() => setNav('explore')}
            className="text-xs text-[#A0A0A0] hover:text-[#F5F5F5] whitespace-nowrap"
          >
            View Explore
          </button>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          {albums.slice(0, 8).map((album) => {
            const albumTracks = tracks.filter((t) => t.albumId === album.id);
            return (
              <div
                key={album.id}
                className="group liquid-glass rounded-[24px] p-3.5 hover:-translate-y-1 hover:border-white/20 transition-all duration-300"
              >
                <div className="relative aspect-square rounded-xl overflow-hidden mb-3">
                  <Artwork
                    src={album.coverUrl}
                    alt={`${album.title} by ${album.artistName}`}
                    className="w-full h-full"
                    rounded="xl"
                  />
                  {albumTracks[0] && (
                    <button
                      type="button"
                      onClick={() => playTrack(albumTracks[0], albumTracks)}
                      aria-label={`Play album ${album.title}`}
                      className="absolute bottom-3 right-3 w-11 h-11 rounded-full bg-[#F5F5F5] text-[#080808] flex items-center justify-center opacity-95 md:opacity-0 md:group-hover:opacity-100 transition-opacity shadow-lg"
                    >
                      <Play className="w-4 h-4 fill-[#080808] ml-0.5" />
                    </button>
                  )}
                </div>
                <p className="text-sm font-medium text-[#F5F5F5] truncate">{album.title}</p>
                <p className="text-xs text-[#A0A0A0] truncate mt-0.5">
                  {album.artistName} · {album.releaseYear}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* C. Recently Played + D. Made for You */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-6">
          <h2 className="text-lg font-semibold text-[#F5F5F5] mb-3">Recently Played</h2>
          {recentTracks.length === 0 ? (
            <div className="liquid-glass rounded-[24px] p-6">
              <p className="text-sm font-medium text-[#F5F5F5]">No listening history yet</p>
              <p className="text-xs text-[#A0A0A0] mt-1 leading-relaxed">
                {user
                  ? 'Tracks you stream will appear here so you can resume listening across devices.'
                  : 'Sign in and play tracks to track your listening history and personalize recommendations.'}
              </p>
              <button
                type="button"
                onClick={handlePlayAll}
                className="mt-4 px-4 py-2 rounded-full liquid-glass-pill text-xs font-medium text-[#F5F5F5] hover:bg-white/[0.16]"
              >
                Start First Session
              </button>
            </div>
          ) : (
            <div className="liquid-glass rounded-[24px] p-2 divide-y divide-white/[0.06]">
              {recentTracks.map((t, i) => (
                <TrackRow key={t.id} track={t} index={i} queueContext={recentTracks} />
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-lg font-semibold text-[#F5F5F5]">Made For You</h2>
            <button
              type="button"
              onClick={() => setNav('playlists')}
              className="text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
            >
              All Playlists
            </button>
          </div>
          <div className="space-y-3">
            {playlists.slice(0, 3).map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => openPlaylist(pl.id)}
                className="w-full flex items-center gap-4 p-3 rounded-[24px] liquid-glass hover:-translate-y-0.5 hover:border-white/20 transition-all duration-200 text-left"
              >
                <Artwork src={pl.coverUrl} alt={pl.title} className="w-14 h-14" rounded="xl" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[#F5F5F5] truncate">{pl.title}</p>
                  <p className="text-xs text-[#A0A0A0] truncate mt-0.5">{pl.description}</p>
                  <p className="text-[11px] text-[#666666] mt-1 font-mono-tabular">
                    {pl.ownerName} · {pl.trackIds.length} tracks
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* E. Trending Tracks */}
      <section>
        <div className="flex items-baseline justify-between mb-3">
          <h2 className="text-lg font-semibold text-[#F5F5F5]">Trending on AURIX</h2>
          <span className="text-xs text-[#666666]">Verified catalog streams</span>
        </div>
        <div className="liquid-glass rounded-[24px] p-2 divide-y divide-white/[0.06]">
          {trendingTracks.map((track, idx) => (
            <TrackRow
              key={track.id}
              track={track}
              index={idx}
              queueContext={trendingTracks}
              subtitleExtra={`${track.playCount.toLocaleString()} plays`}
            />
          ))}
        </div>
      </section>

      {/* F. Social Activity & Active Jam Rooms */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-lg font-semibold text-[#F5F5F5]">Active Jam Rooms</h2>
            <button
              type="button"
              onClick={() => setNav('jam')}
              className="text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
            >
              Manage Rooms
            </button>
          </div>
          {jamRooms.length === 0 ? (
            <div className="liquid-glass rounded-[24px] p-6">
              <p className="text-sm text-[#F5F5F5]">No public Jam Rooms live right now</p>
              <button
                type="button"
                onClick={() => setNav('jam')}
                className="mt-3 px-4 py-2 rounded-full bg-[#F5F5F5] text-[#080808] text-xs font-semibold"
              >
                Host a Jam Room
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {jamRooms.slice(0, 4).map((room) => {
                const activeTrack = tracks.find((t) => t.id === room.playback.currentTrackId);
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => setNav('jam')}
                    className="p-4 rounded-[24px] liquid-glass hover:-translate-y-0.5 hover:border-white/20 transition-all duration-200 text-left"
                  >
                    <div className="flex items-center justify-between text-xs text-[#666666] font-mono-tabular">
                      <span>{room.roomCode}</span>
                      <span>{room.participants.length} listening</span>
                    </div>
                    <p className="mt-2 text-sm font-semibold text-[#F5F5F5] truncate">{room.name}</p>
                    <p className="text-xs text-[#A0A0A0] truncate mt-0.5">
                      Host: {room.hostName}
                      {activeTrack ? ` · ${activeTrack.title}` : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-lg font-semibold text-[#F5F5F5]">Community & Artists</h2>
            <button
              type="button"
              onClick={() => setNav('artists')}
              className="text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
            >
              All Artists
            </button>
          </div>
          <div className="liquid-glass rounded-[24px] p-4 space-y-3">
            {friends.slice(0, 3).map((friend) => {
              const listening = tracks.find((t) => t.id === friend.currentTrackId);
              return (
                <div key={friend.id} className="flex items-center gap-3">
                  <Artwork
                    src={friend.avatarUrl}
                    alt={friend.displayName}
                    className="w-10 h-10"
                    rounded="full"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[#F5F5F5] truncate">
                      {friend.displayName}
                    </p>
                    <p className="text-[11px] text-[#A0A0A0] truncate">
                      {listening ? `Listening to ${listening.title}` : friend.isOnline ? 'Online' : 'Offline'}
                    </p>
                  </div>
                </div>
              );
            })}
            <div className="pt-3 border-t border-white/10 flex items-center gap-2 overflow-x-auto">
              {artists.map((art) => (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => openArtist(art.id)}
                  className="shrink-0 text-xs text-[#A0A0A0] hover:text-[#F5F5F5] px-2.5 py-1.5 rounded-lg bg-[#171717] border border-white/10"
                >
                  {art.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
