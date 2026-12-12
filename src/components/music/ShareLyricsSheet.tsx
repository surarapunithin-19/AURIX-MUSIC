import React, { useEffect, useState } from 'react';
import { Check, ChevronLeft, Mic2, Share2, X } from 'lucide-react';
import { aurixApi } from '../../services/api';
import { useAurixStore } from '../../store/useAurixStore';
import type { Track, TrackLyrics } from '../../types/aurix';
import { triggerHapticTap } from '../../utils/liquidGlass';
import { cleanShareTitle } from '../../utils/songTitleClean';
import { LiquidGlassSheetFrame } from './LiquidGlassSheetFrame';

interface ShareLyricsSheetProps {
  track: Track;
  onClose: () => void;
  onBack: () => void;
}

const MAX_SELECTED_LINES = 5;

export const ShareLyricsSheet: React.FC<ShareLyricsSheetProps> = ({
  track,
  onClose,
  onBack,
}) => {
  const { openShareSong, pushToast } = useAurixStore();
  const cleanTitle = cleanShareTitle(track.title, track.artistName);

  const [loading, setLoading] = useState(true);
  const [lyrics, setLyrics] = useState<TrackLyrics | null>(null);
  const [unavailableMsg, setUnavailableMsg] = useState<string | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLyrics(null);
    setUnavailableMsg(null);
    setSelectedIndices([]);

    void aurixApi
      .fetchLyrics(track.id, cleanTitle, track.artistName)
      .then((res) => {
        if (cancelled) return;
        if (res.available && res.lyrics && res.lyrics.lines.length > 0) {
          setLyrics(res.lyrics);
        } else {
          setUnavailableMsg(
            res.message || "We couldn't find lyrics for this song yet."
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUnavailableMsg("We couldn't find lyrics for this song yet.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [track.id, cleanTitle, track.artistName]);

  const toggleLine = (idx: number) => {
    triggerHapticTap(8);
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) {
        return prev.filter((i) => i !== idx);
      }
      if (prev.length >= MAX_SELECTED_LINES) {
        pushToast(`Select up to ${MAX_SELECTED_LINES} lines`);
        return prev;
      }
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const handleContinue = () => {
    if (!lyrics || selectedIndices.length === 0) return;
    const chosenLines = selectedIndices
      .map((i) => lyrics.lines[i]?.text?.trim() || '')
      .filter(Boolean)
      .slice(0, MAX_SELECTED_LINES);
    if (chosenLines.length === 0) return;
    triggerHapticTap(12);
    openShareSong(track, chosenLines);
  };

  return (
    <LiquidGlassSheetFrame
      track={track}
      ariaLabel={`Share lyrics for ${cleanTitle}`}
      testId="share-lyrics-sheet"
      onClose={onClose}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to song options"
          className="w-11 h-11 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div className="text-center min-w-0">
          <h2 className="text-[16px] font-bold text-white truncate">Share Lyrics</h2>
          <p className="text-[11.5px] text-white/70 truncate">
            {lyrics
              ? `Tap up to ${MAX_SELECTED_LINES} lines (${selectedIndices.length}/${MAX_SELECTED_LINES})`
              : cleanTitle}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close Share Lyrics"
          className="w-11 h-11 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="h-px w-full bg-white/15 mb-3" role="separator" />

      {loading ? (
        <div className="space-y-2.5 py-4" aria-busy="true">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-11 rounded-2xl bg-white/10 animate-pulse" />
          ))}
        </div>
      ) : lyrics && lyrics.lines.length > 0 ? (
        <>
          <div className="max-h-[46dvh] overflow-y-auto space-y-1.5 pr-1">
            {lyrics.lines.map((line, idx) => {
              const selected = selectedIndices.includes(idx);
              return (
                <button
                  key={`${line.timeSeconds}-${idx}`}
                  type="button"
                  onClick={() => toggleLine(idx)}
                  aria-pressed={selected}
                  data-testid={`lyric-pick-line-${idx}`}
                  className={`liquid-glass-row w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left text-[15px] leading-snug ${
                    selected
                      ? 'bg-[#ffb347]/20 border border-[#ffb347]/50 text-white font-semibold'
                      : 'text-white/85 border border-transparent'
                  }`}
                >
                  <span className="flex-1">{line.text}</span>
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                      selected
                        ? 'bg-[#ffb347] border-[#ffb347] text-[#111114]'
                        : 'border-white/30 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  </span>
                </button>
              );
            })}
          </div>

          <div className="pt-3 mt-2 border-t border-white/15">
            <button
              type="button"
              disabled={selectedIndices.length === 0}
              onClick={handleContinue}
              data-testid="share-lyrics-continue"
              className="w-full min-h-[48px] rounded-2xl bg-[#ffb347] text-[#111114] font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-40 transition-opacity"
            >
              <Share2 className="w-4 h-4" />
              <span>
                {selectedIndices.length > 0
                  ? `Continue with ${selectedIndices.length} ${selectedIndices.length === 1 ? 'line' : 'lines'}`
                  : 'Select lines to share'}
              </span>
            </button>
          </div>
        </>
      ) : (
        <div
          data-testid="share-lyrics-empty"
          className="py-10 px-4 text-center flex flex-col items-center gap-3"
        >
          <div className="w-12 h-12 rounded-full bg-white/10 border border-white/20 flex items-center justify-center text-white/80">
            <Mic2 className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-white">No lyrics available</p>
          <p className="text-xs text-white/70 max-w-[260px]">
            {unavailableMsg || "We couldn't find lyrics for this song yet."}
          </p>
          <button
            type="button"
            onClick={() => openShareSong(track)}
            className="mt-2 min-h-[44px] px-5 rounded-full bg-[#ffb347] text-[#111114] text-xs font-semibold"
          >
            Share Song Card Instead
          </button>
        </div>
      )}
    </LiquidGlassSheetFrame>
  );
};
