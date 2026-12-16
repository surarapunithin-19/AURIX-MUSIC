import React, { useEffect, useState } from 'react';
import { Loader2, Play, Plus, Sparkles } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { aurixApi } from '../services/api';
import { useAurixStore } from '../store/useAurixStore';
import type { RecommendationResult } from '../types/aurix';
import { CreateAiPlaylistModal } from '../components/music/CreateAiPlaylistModal';
import { TrackRow } from '../components/music/TrackRow';

const MOODS = [
  'Relaxing',
  'Focus',
  'Workout',
  'Travel',
  'Party',
  'Calm Evening',
  'Emotional',
];

const SMART_PLAYLISTS = [
  'Daily Mix',
  'Discover Weekly',
  'Similar Sounds',
  'New Artist Discovery',
  'Personal Favourites',
];

const EXAMPLE_PROMPTS = [
  'Find peaceful instrumental music for late-night reading.',
  'Create a calm evening playlist with felt piano and ambient textures.',
  'Recommend kinetic minimal tracks for midnight city travel.',
];

export const DiscoverAIPage: React.FC = () => {
  const { playTrack } = usePlayer();
  const { createPlaylist, pushToast } = useAurixStore();

  const [prompt, setPrompt] = useState('');
  const [selectedMood, setSelectedMood] = useState<string>('Calm Evening');
  const [result, setResult] = useState<RecommendationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);

  const runRecommendation = async (payload: {
    mood?: string;
    query?: string;
    smartPlaylistType?: string;
  }) => {
    setLoading(true);
    setError(null);
    try {
      const res = await aurixApi.recommendAi(payload);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate recommendations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runRecommendation({ mood: 'Calm Evening' });
  }, []);

  const handleSaveAsPlaylist = async () => {
    if (!result || result.items.length === 0) return;
    const pl = await createPlaylist({
      title: result.title,
      description: result.summary,
      isPublic: false,
      trackIds: result.items.map((i) => i.track.id),
    });
    if (pl) pushToast(`Saved "${pl.title}" to Playlists`);
  };

  const resultTracks = result ? result.items.map((i) => i.track) : [];

  return (
    <div className="space-y-10 pb-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#A0A0A0]">
            <Sparkles className="w-4 h-4 text-[#F5F5F5]" />
            <span>AURIX Intelligence</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F5] mt-1">
            Discover AI
          </h1>
          <p className="text-sm text-[#A0A0A0] mt-1 max-w-2xl">
            Describe a mood, setting, or sonic texture. AURIX Intelligence recommends exclusively from verified playable tracks in the catalogue.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAiModalOpen(true)}
          data-testid="discover-create-with-ai-button"
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white whitespace-nowrap"
        >
          <Sparkles className="w-4 h-4" />
          <span>Create with AI</span>
        </button>
      </div>

      {/* Natural Language Prompt */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!prompt.trim()) return;
          setSelectedMood('');
          void runRecommendation({ query: prompt.trim() });
        }}
        className="liquid-glass rounded-2xl p-4 sm:p-5 space-y-3"
      >
        <label htmlFor="ai-prompt-input" className="block text-xs text-[#A0A0A0]">
          Natural-language music search
        </label>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            id="ai-prompt-input"
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g. Find peaceful instrumental music for midnight focus…"
            className="flex-1 rounded-xl liquid-glass-input px-4 py-2.5 text-sm text-[#F5F5F5] placeholder-[#787882] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !prompt.trim()}
            className="px-5 py-2.5 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-40 whitespace-nowrap"
          >
            {loading ? 'Curating…' : 'Curate Selection'}
          </button>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          {EXAMPLE_PROMPTS.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                setPrompt(ex);
                setSelectedMood('');
                void runRecommendation({ query: ex });
              }}
              className="text-left text-xs text-[#A0A0A0] hover:text-[#F5F5F5] px-3 py-1.5 rounded-lg bg-[#111111] border border-white/10"
            >
              "{ex}"
            </button>
          ))}
        </div>
      </form>

      {/* Mood Discovery & Smart Playlists */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 space-y-3">
          <h2 className="text-sm font-semibold text-[#F5F5F5]">Mood Discovery</h2>
          <div className="flex flex-wrap gap-2">
            {MOODS.map((mood) => (
              <button
                key={mood}
                type="button"
                onClick={() => {
                  setSelectedMood(mood);
                  setPrompt('');
                  void runRecommendation({ mood });
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                  selectedMood === mood
                    ? 'bg-[#F5F5F5] text-[#080808] border-[#F5F5F5]'
                    : 'bg-[#111111] text-[#A0A0A0] border-white/10 hover:text-[#F5F5F5]'
                }`}
              >
                {mood}
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 space-y-3">
          <h2 className="text-sm font-semibold text-[#F5F5F5]">Smart Playlists</h2>
          <div className="flex flex-wrap gap-2">
            {SMART_PLAYLISTS.map((smart) => (
              <button
                key={smart}
                type="button"
                onClick={() => {
                  setSelectedMood(smart);
                  setPrompt('');
                  void runRecommendation({ smartPlaylistType: smart });
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                  selectedMood === smart
                    ? 'bg-[#F5F5F5] text-[#080808] border-[#F5F5F5]'
                    : 'bg-[#111111] text-[#A0A0A0] border-white/10 hover:text-[#F5F5F5]'
                }`}
              >
                {smart}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Results */}
      <section className="liquid-glass rounded-2xl p-6 space-y-5">
        {loading ? (
          <div className="space-y-3 py-2" aria-label="Curating catalog tracks">
            <div className="flex items-center gap-2 text-xs text-[#A0A0A0] mb-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Curating playable tracks…</span>
            </div>
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="flex items-center gap-3 py-2">
                <div className="w-11 h-11 rounded-lg aurix-skeleton shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-2/5 rounded aurix-skeleton" />
                  <div className="h-3 w-3/5 rounded aurix-skeleton" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <p className="text-sm text-[#F5F5F5]">{error}</p>
        ) : result ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-white/10">
              <div>
                <p className="text-xs text-[#666666]">
                  {result.source === 'gemini'
                    ? 'Curated with Gemini AI'
                    : 'Curated with AURIX Metadata Engine'}
                </p>
                <h2 className="text-xl font-semibold text-[#F5F5F5] mt-0.5">{result.title}</h2>
                <p className="text-sm text-[#A0A0A0] mt-1">{result.summary}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={resultTracks.length === 0}
                  onClick={() => resultTracks[0] && playTrack(resultTracks[0], resultTracks)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-40"
                >
                  <Play className="w-3.5 h-3.5 fill-[#080808]" />
                  <span>Play Mix</span>
                </button>
                <button
                  type="button"
                  disabled={resultTracks.length === 0}
                  onClick={() => void handleSaveAsPlaylist()}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#F5F5F5] hover:bg-[#202020]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Save Playlist</span>
                </button>
              </div>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {result.items.map((item, idx) => (
                <div key={item.track.id} className="py-2">
                  <TrackRow track={item.track} index={idx} queueContext={resultTracks} />
                  <p className="pl-14 sm:pl-20 pr-4 pb-2 text-xs text-[#A0A0A0]">
                    Why suggested: {item.explanation}
                  </p>
                </div>
              ))}
            </div>
          </>
        ) : null}
      </section>

      <CreateAiPlaylistModal open={aiModalOpen} onClose={() => setAiModalOpen(false)} />
    </div>
  );
};
