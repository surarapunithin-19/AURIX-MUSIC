import React, { useId } from 'react';
import { getBuiltInAvatarMeta, type BuiltInAvatarMeta } from '../../data/builtInAvatars';

interface BuiltInAvatarSvgProps {
  avatarId: string;
  className?: string;
  title?: string;
}

function renderArtwork(meta: BuiltInAvatarMeta, uid: string): React.ReactNode {
  const skin = meta.skin || '#ECC1A1';
  const a = meta.accent;
  const s = meta.secondary;

  switch (meta.id) {
    // ── CHARACTERS (8) ──────────────────────────────────────────────
    case 'char-detective':
      return (
        <>
          {/* Coat collar */}
          <path d="M18 100 C20 75 80 75 82 100 Z" fill="#475569" />
          <path d="M36 78 L50 96 L64 78 Z" fill="#CBD5E1" />
          {/* Head */}
          <circle cx="50" cy="52" r="19" fill={skin} />
          {/* Fedora */}
          <ellipse cx="50" cy="36" rx="26" ry="5" fill={a} />
          <path d="M32 36 C33 21 38 18 50 18 C62 18 67 21 68 36 Z" fill="#B07D52" />
          <rect x="33" y="31" width="34" height="4" rx="2" fill="#1E293B" />
          {/* Eyes & brow */}
          <circle cx="43" cy="51" r="2.3" fill="#1E293B" />
          <circle cx="57" cy="51" r="2.3" fill="#1E293B" />
          <path d="M44 60 Q50 63 56 60" stroke="#7C4D34" strokeWidth="2.4" fill="none" strokeLinecap="round" />
          {/* Magnifier */}
          <circle cx="72" cy="68" r="11" fill="#0F172A" stroke="#E2E8F0" strokeWidth="3.5" />
          <circle cx="72" cy="68" r="8.5" fill={s} opacity="0.45" />
          <path d="M69 64 A4 4 0 0 1 74 63" stroke="#FFFFFF" strokeWidth="1.8" fill="none" strokeLinecap="round" />
          <line x1="80" y1="76" x2="90" y2="87" stroke="#D4A373" strokeWidth="4.5" strokeLinecap="round" />
        </>
      );

    case 'char-hacker':
      return (
        <>
          {/* Hoodie body + hood */}
          <path d="M14 100 C16 74 84 74 86 100 Z" fill={s} />
          <path d="M23 56 C23 22 77 22 77 56 L77 82 L23 82 Z" fill="#132A33" />
          {/* Inner face shadow & face */}
          <circle cx="50" cy="52" r="17.5" fill={skin} />
          {/* Rectangular tech glasses */}
          <rect x="34" y="45" width="13.5" height="9" rx="2.5" fill="#091418" stroke={a} strokeWidth="2" />
          <rect x="52.5" y="45" width="13.5" height="9" rx="2.5" fill="#091418" stroke={a} strokeWidth="2" />
          <line x1="47.5" y1="49" x2="52.5" y2="49" stroke={a} strokeWidth="2" />
          <line x1="37" y1="49.5" x2="43" y2="49.5" stroke={a} strokeWidth="1.8" strokeLinecap="round" />
          <line x1="56" y1="49.5" x2="62" y2="49.5" stroke={a} strokeWidth="1.8" strokeLinecap="round" />
          {/* Drawstrings */}
          <line x1="41" y1="76" x2="41" y2="91" stroke={a} strokeWidth="2.5" strokeLinecap="round" />
          <line x1="59" y1="76" x2="59" y2="91" stroke={a} strokeWidth="2.5" strokeLinecap="round" />
        </>
      );

    case 'char-chef':
      return (
        <>
          {/* Uniform + scarf */}
          <path d="M18 100 C20 75 80 75 82 100 Z" fill="#F8FAFC" />
          <path d="M40 77 L50 88 L60 77 Z" fill={s} />
          {/* Face */}
          <circle cx="50" cy="56" r="18" fill={skin} />
          {/* Chef toque */}
          <path d="M33 42 L33 31 C26 30 25 18 35 16 C39 10 61 10 65 16 C75 18 74 30 67 31 L67 42 Z" fill={a} />
          <rect x="33" y="38" width="34" height="6" rx="2" fill="#E2E8F0" />
          {/* Eyes & cheerful mustache */}
          <circle cx="43.5" cy="54" r="2.3" fill="#1E293B" />
          <circle cx="56.5" cy="54" r="2.3" fill="#1E293B" />
          <path d="M37 63 C42 60 47 61 50 64 C53 61 58 60 63 63 C59 67 53 66 50 64 C47 66 41 67 37 63 Z" fill="#451A03" />
        </>
      );

    case 'char-astronaut':
      return (
        <>
          {/* Space suit shoulders */}
          <path d="M16 100 C18 74 82 74 84 100 Z" fill={s} />
          <rect x="39" y="83" width="22" height="10" rx="3" fill="#CBD5E1" />
          <circle cx="45" cy="88" r="2" fill={a} />
          <circle cx="55" cy="88" r="2" fill="#F97316" />
          {/* Helmet */}
          <circle cx="50" cy="49" r="26" fill={s} />
          <rect x="29" y="32" width="42" height="32" rx="16" fill="#0F172A" />
          <ellipse cx="42" cy="43" rx="10" ry="6" fill={a} opacity="0.35" />
          <path d="M36 40 Q43 35 52 37" stroke="#FFFFFF" strokeWidth="2.5" fill="none" strokeLinecap="round" opacity="0.7" />
          {/* Little floating stars */}
          <circle cx="20" cy="24" r="2.2" fill={a} />
          <circle cx="80" cy="22" r="1.8" fill="#FDE047" />
          <circle cx="84" cy="46" r="1.5" fill="#FFFFFF" opacity="0.7" />
        </>
      );

    case 'char-samurai':
      return (
        <>
          {/* Armor shoulders */}
          <path d="M16 100 C18 75 82 75 84 100 Z" fill={s} />
          <path d="M36 77 L50 92 L64 77" stroke={a} strokeWidth="3.5" fill="none" strokeLinecap="round" />
          {/* Face */}
          <circle cx="50" cy="54" r="17.5" fill={skin} />
          {/* Kabuto helmet & crescent crest */}
          <path d="M25 50 C25 27 75 27 75 50 L69 44 L31 44 Z" fill="#111827" />
          <path d="M33 25 L50 37 L67 25 L55 41 L45 41 Z" fill={a} />
          {/* Determined eyes & brow */}
          <line x1="39" y1="50" x2="46" y2="52" stroke="#111827" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="61" y1="50" x2="54" y2="52" stroke="#111827" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="43" cy="55" r="2.1" fill="#111827" />
          <circle cx="57" cy="55" r="2.1" fill="#111827" />
          <path d="M44 64 L56 64" stroke="#7C4D34" strokeWidth="2.4" strokeLinecap="round" />
        </>
      );

    case 'char-pirate':
      return (
        <>
          {/* Coat */}
          <path d="M16 100 C18 75 82 75 84 100 Z" fill={s} />
          <path d="M38 77 L50 95 L62 77 Z" fill="#F8FAFC" />
          {/* Head */}
          <circle cx="50" cy="55" r="18" fill={skin} />
          {/* Pirate hat */}
          <path d="M20 42 C32 23 68 23 80 42 C66 44 34 44 20 42 Z" fill="#111827" />
          <circle cx="50" cy="34" r="4" fill={a} />
          {/* Eyepatch + strap */}
          <line x1="33" y1="47" x2="67" y2="54" stroke="#111827" strokeWidth="2.5" />
          <circle cx="43" cy="52" r="5.5" fill="#111827" />
          <circle cx="58" cy="53" r="2.3" fill="#111827" />
          {/* Smirk & earring */}
          <path d="M44 64 Q52 67 58 61" stroke="#6B3E26" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <circle cx="31" cy="60" r="3.2" fill="none" stroke={a} strokeWidth="2.2" />
        </>
      );

    case 'char-wizard':
      return (
        <>
          {/* Robe */}
          <path d="M16 100 C18 74 82 74 84 100 Z" fill={s} />
          {/* Head & beard */}
          <circle cx="50" cy="54" r="17.5" fill={skin} />
          <path d="M34 59 C34 78 44 88 50 91 C56 88 66 78 66 59 C58 65 42 65 34 59 Z" fill="#F8FAFC" />
          {/* Pointed hat */}
          <ellipse cx="50" cy="40" rx="27" ry="5.5" fill="#311068" />
          <path d="M32 39 L52 10 L68 39 Z" fill="#3B157A" />
          <path d="M51 22 L53 26 L57 26 L54 29 L55 33 L51 30 L47 33 L48 29 L45 26 L49 26 Z" fill={a} />
          {/* Twinkling eyes */}
          <circle cx="43" cy="52" r="2.3" fill="#1E1B4B" />
          <circle cx="57" cy="52" r="2.3" fill="#1E1B4B" />
        </>
      );

    case 'char-superhero':
      return (
        <>
          {/* Flowing cape */}
          <path d="M12 100 L22 71 L78 71 L88 100 Z" fill={a} />
          <path d="M26 100 C28 77 72 77 74 100 Z" fill="#1E3A8A" />
          <circle cx="50" cy="87" r="7" fill={s} />
          {/* Face + hair */}
          <circle cx="50" cy="52" r="18" fill={skin} />
          <path d="M31 46 C32 28 68 28 69 46 C61 39 39 39 31 46 Z" fill="#0F172A" />
          {/* Domino mask */}
          <path d="M33 47 C40 45 47 47 50 50 C53 47 60 45 67 47 L65 56 C59 57 53 56 50 53 C47 56 41 57 35 56 Z" fill={a} />
          <circle cx="42.5" cy="51.5" r="2.2" fill="#FFFFFF" />
          <circle cx="57.5" cy="51.5" r="2.2" fill="#FFFFFF" />
          <path d="M44 63 Q50 67 56 63" stroke="#7C4D34" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        </>
      );

    // ── VIBES (8) ───────────────────────────────────────────────────
    case 'vibe-headphones':
      return (
        <>
          <path d="M20 100 C22 76 78 76 80 100 Z" fill="#4338CA" />
          {/* Headband */}
          <path d="M26 52 C26 24 74 24 74 52" stroke={a} strokeWidth="6" fill="none" strokeLinecap="round" />
          <circle cx="50" cy="53" r="18" fill={skin} />
          {/* Hair swoosh */}
          <path d="M33 45 C37 33 63 33 67 45 C58 41 42 41 33 45 Z" fill="#1E1B4B" />
          {/* Ear cups */}
          <rect x="23" y="45" width="9" height="19" rx="4.5" fill={s} />
          <rect x="68" y="45" width="9" height="19" rx="4.5" fill={s} />
          {/* Closed vibe eyes & smile */}
          <path d="M40 54 Q43.5 51 47 54" stroke="#1E1B4B" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <path d="M53 54 Q56.5 51 60 54" stroke="#1E1B4B" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          <path d="M44 62 Q50 66 56 62" stroke="#7C4D34" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </>
      );

    case 'vibe-guitarist':
      return (
        <>
          <path d="M18 100 C20 75 80 75 82 100 Z" fill="#7C2D12" />
          {/* Guitar neck diagonally */}
          <rect x="64" y="22" width="7" height="58" rx="3" transform="rotate(24 67 51)" fill={a} />
          <ellipse cx="45" cy="88" rx="18" ry="13" fill="#EA580C" />
          <circle cx="45" cy="86" r="5" fill="#431407" />
          {/* Face + beanie */}
          <circle cx="48" cy="50" r="17" fill={skin} />
          <path d="M31 44 C32 26 64 26 65 44 Z" fill={s} />
          <rect x="30" y="40" width="36" height="6" rx="3" fill="#F59E0B" />
          <circle cx="42.5" cy="51" r="2.2" fill="#271206" />
          <circle cx="53.5" cy="51" r="2.2" fill="#271206" />
          <path d="M44 59 Q48 63 53 59" stroke="#7C4D34" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </>
      );

    case 'vibe-dj':
      return (
        <>
          <path d="M18 100 C20 76 80 76 82 100 Z" fill="#3B0764" />
          {/* Turntable platter at bottom */}
          <rect x="20" y="80" width="60" height="20" rx="5" fill="#0F172A" />
          <circle cx="38" cy="91" r="8" fill="#1E293B" stroke={a} strokeWidth="2" />
          <circle cx="62" cy="91" r="8" fill="#1E293B" stroke={s} strokeWidth="2" />
          {/* Face + neon headphones */}
          <path d="M27 50 C27 24 73 24 73 50" stroke={a} strokeWidth="5.5" fill="none" strokeLinecap="round" />
          <circle cx="50" cy="51" r="17" fill={skin} />
          <rect x="24" y="43" width="8.5" height="17" rx="4" fill={s} />
          <rect x="67.5" y="43" width="8.5" height="17" rx="4" fill={s} />
          <rect x="37" y="46" width="11" height="7" rx="3" fill="#0F172A" />
          <rect x="52" y="46" width="11" height="7" rx="3" fill="#0F172A" />
          <line x1="48" y1="49" x2="52" y2="49" stroke="#0F172A" strokeWidth="2" />
          <path d="M44 60 Q50 64 56 60" stroke="#7C4D34" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </>
      );

    case 'vibe-rockstar':
      return (
        <>
          <path d="M18 100 C20 75 80 75 82 100 Z" fill="#18181B" />
          <path d="M40 78 L50 92 L60 78" stroke="#E2E8F0" strokeWidth="2" fill="none" />
          <circle cx="50" cy="54" r="17" fill={skin} />
          {/* Spiky hair */}
          <path d="M30 46 L28 31 L39 36 L47 20 L55 34 L67 24 L69 44 Z" fill="#18181B" />
          {/* Star-cut bold shades */}
          <polygon points="34,47 48,47 46,56 35,55" fill={a} />
          <polygon points="52,47 66,47 65,55 54,56" fill={a} />
          <line x1="48" y1="49" x2="52" y2="49" stroke={s} strokeWidth="2" />
          <path d="M44 63 Q51 67 57 62" stroke="#7C4D34" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        </>
      );

    case 'vibe-dancer':
      return (
        <>
          {/* Motion groove arcs */}
          <path d="M16 42 Q22 30 30 26" stroke={s} strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.7" />
          <path d="M84 42 Q78 30 70 26" stroke={a} strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.7" />
          <path d="M18 100 C22 74 78 74 82 100 Z" fill={a} />
          <circle cx="50" cy="51" r="17.5" fill={skin} />
          <circle cx="67" cy="37" r="7.5" fill="#1F2937" />
          <path d="M32 45 C36 30 64 30 68 45 C58 39 42 39 32 45 Z" fill="#1F2937" />
          <circle cx="43.5" cy="51" r="2.2" fill="#1F2937" />
          <circle cx="56.5" cy="51" r="2.2" fill="#1F2937" />
          <path d="M43 60 Q50 66 57 60" stroke="#7C4D34" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        </>
      );

    case 'vibe-gamer':
      return (
        <>
          <path d="M18 100 C20 76 80 76 82 100 Z" fill="#334155" />
          <path d="M27 50 C27 24 73 24 73 50" stroke={a} strokeWidth="5.5" fill="none" strokeLinecap="round" />
          <circle cx="50" cy="51" r="17" fill={skin} />
          <path d="M33 44 C36 33 64 33 67 44 C59 40 41 40 33 44 Z" fill="#0F172A" />
          <rect x="24" y="43" width="8.5" height="17" rx="4" fill={a} />
          <rect x="67.5" y="43" width="8.5" height="17" rx="4" fill={a} />
          {/* Boom mic */}
          <path d="M71 58 Q66 66 55 66" stroke={s} strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <circle cx="54" cy="66" r="2.5" fill={s} />
          <circle cx="43.5" cy="51" r="2.2" fill="#0F172A" />
          <circle cx="56.5" cy="51" r="2.2" fill="#0F172A" />
          {/* Mini controller silhouette */}
          <rect x="35" y="83" width="30" height="12" rx="6" fill="#0F172A" />
          <circle cx="42" cy="89" r="2" fill={s} />
          <circle cx="58" cy="89" r="2" fill={a} />
        </>
      );

    case 'vibe-bookworm':
      return (
        <>
          <path d="M18 100 C20 75 80 75 82 100 Z" fill="#4D7C0F" />
          <circle cx="50" cy="50" r="17.5" fill={skin} />
          <path d="M32 43 C35 30 65 30 68 43 C58 38 42 38 32 43 Z" fill="#78350F" />
          {/* Round glasses */}
          <circle cx="42" cy="51" r="6.5" fill="none" stroke="#1E293B" strokeWidth="2.4" />
          <circle cx="58" cy="51" r="6.5" fill="none" stroke="#1E293B" strokeWidth="2.4" />
          <line x1="48.5" y1="51" x2="51.5" y2="51" stroke="#1E293B" strokeWidth="2.2" />
          <circle cx="42" cy="51" r="1.8" fill="#1E293B" />
          <circle cx="58" cy="51" r="1.8" fill="#1E293B" />
          {/* Open book */}
          <path d="M27 77 L50 82 L73 77 L73 96 L50 100 L27 96 Z" fill={a} />
          <line x1="50" y1="82" x2="50" y2="100" stroke="#92400E" strokeWidth="2" />
        </>
      );

    case 'vibe-coolcat':
      return (
        <>
          <path d="M18 100 C20 77 80 77 82 100 Z" fill="#18181B" />
          {/* Cat ears */}
          <polygon points="27,46 31,20 46,35" fill="#F59E0B" />
          <polygon points="73,46 69,20 54,35" fill="#F59E0B" />
          <polygon points="31,42 34,26 43,36" fill="#FDE68A" />
          <polygon points="69,42 66,26 57,36" fill="#FDE68A" />
          {/* Cat head */}
          <ellipse cx="50" cy="55" rx="23" ry="19" fill="#F59E0B" />
          {/* Cool sunglasses */}
          <rect x="31" y="46" width="17" height="10" rx="3" fill={s} />
          <rect x="52" y="46" width="17" height="10" rx="3" fill={s} />
          <line x1="48" y1="49" x2="52" y2="49" stroke={s} strokeWidth="2.5" />
          <line x1="34" y1="49" x2="39" y2="49" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
          {/* Cat nose & whiskers */}
          <polygon points="47,60 53,60 50,64" fill="#18181B" />
          <path d="M45 66 Q50 69 55 66" stroke="#18181B" strokeWidth="2" fill="none" strokeLinecap="round" />
        </>
      );

    // ── ABSTRACT (8 — Claude-style geometric shapes) ─────────────────
    case 'abs-sunburst':
      return (
        <g transform="translate(50 50)">
          {Array.from({ length: 12 }).map((_, i) => (
            <path
              key={i}
              d="M-3.5 -13 L0 -37 L3.5 -13 Z"
              fill={i % 2 === 0 ? a : s}
              transform={`rotate(${i * 30})`}
            />
          ))}
          <circle cx="0" cy="0" r="10" fill={a} />
        </g>
      );

    case 'abs-blob':
      return (
        <>
          <path
            d="M27 36 C36 20 67 21 75 38 C84 56 71 78 52 79 C32 80 18 55 27 36 Z"
            fill={a}
          />
          <path
            d="M36 46 C43 34 62 35 66 49 C71 62 59 73 46 72 C33 70 29 58 36 46 Z"
            fill={s}
            opacity="0.88"
          />
          <circle cx="57" cy="40" r="7" fill="#FFF8EE" opacity="0.8" />
        </>
      );

    case 'abs-circles':
      return (
        <>
          <circle cx="40" cy="44" r="21" fill={a} opacity="0.82" />
          <circle cx="61" cy="54" r="20" fill={s} opacity="0.82" />
          <circle cx="46" cy="65" r="14" fill="#F8FAFC" opacity="0.55" />
        </>
      );

    case 'abs-spiral':
      return (
        <g fill="none" strokeLinecap="round">
          <path
            d="M50 50 C50 44 56 44 56 50 C56 58 43 58 43 49 C43 37 63 37 63 50 C63 66 36 66 36 48 C36 28 72 28 72 51 C72 75 27 75 27 48 C27 20 79 20 80 51"
            stroke={a}
            strokeWidth="4.2"
          />
          <circle cx="50" cy="50" r="3.5" fill={s} />
        </g>
      );

    case 'abs-arcs':
      return (
        <g fill="none" strokeLinecap="round">
          <path d="M18 72 A32 32 0 0 1 82 72" stroke={a} strokeWidth="7" />
          <path d="M27 72 A23 23 0 0 1 73 72" stroke={s} strokeWidth="7" />
          <path d="M36 72 A14 14 0 0 1 64 72" stroke="#FDE68A" strokeWidth="7" />
          <circle cx="50" cy="72" r="5.5" fill="#FFFBEB" />
        </g>
      );

    case 'abs-orb':
      return (
        <>
          <defs>
            <radialGradient id={`${uid}-orb`} cx="35%" cy="32%" r="65%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
              <stop offset="45%" stopColor={a} stopOpacity="0.92" />
              <stop offset="100%" stopColor={s} stopOpacity="0.85" />
            </radialGradient>
          </defs>
          <circle cx="50" cy="50" r="29" fill={`url(#${uid}-orb)`} />
          <ellipse cx="42" cy="39" rx="11" ry="6" transform="rotate(-24 42 39)" fill="#FFFFFF" opacity="0.45" />
        </>
      );

    case 'abs-starburst':
      return (
        <g transform="translate(50 50)">
          <polygon
            points="0,-34 8,-10 34,0 8,10 0,34 -8,10 -34,0 -8,-10"
            fill={a}
          />
          <polygon
            points="0,-24 6,-7 24,0 6,7 0,24 -6,7 -24,0 -6,-7"
            fill={s}
            transform="rotate(45)"
            opacity="0.85"
          />
          <circle cx="0" cy="0" r="6" fill="#FFFFFF" />
        </g>
      );

    case 'abs-waves':
      return (
        <g fill="none" strokeWidth="3.8">
          <circle cx="50" cy="50" r="34" stroke={s} opacity="0.45" />
          <circle cx="50" cy="50" r="25" stroke={a} opacity="0.7" />
          <circle cx="50" cy="50" r="16" stroke={s} opacity="0.9" />
          <circle cx="50" cy="50" r="7" fill={a} stroke="none" />
        </g>
      );

    // ── SERIES VIBES (16 — generic atmospheric genre archetypes) ─────
    case 'sv-crime-boss':
      return (
        <>
          {/* Pinstripe suit & tie */}
          <path d="M16 100 C18 74 82 74 84 100 Z" fill="#171717" />
          <path d="M39 76 L50 96 L61 76 Z" fill="#F8FAFC" />
          <polygon points="48,80 52,80 54,96 50,100 46,96" fill={s} />
          <line x1="29" y1="81" x2="29" y2="100" stroke="#3F3F46" strokeWidth="1.5" />
          <line x1="71" y1="81" x2="71" y2="100" stroke="#3F3F46" strokeWidth="1.5" />
          {/* Head + dark fedora shadow */}
          <circle cx="50" cy="54" r="17.5" fill={skin} />
          <ellipse cx="50" cy="40" rx="26" ry="5" fill="#18181B" />
          <path d="M32 40 C34 23 39 20 50 20 C61 20 66 23 68 40 Z" fill="#27272A" />
          <rect x="33" y="35" width="34" height="3.8" rx="1.5" fill={a} />
          {/* Stoic expression */}
          <circle cx="43.5" cy="53" r="2" fill="#18181B" />
          <circle cx="56.5" cy="53" r="2" fill="#18181B" />
          <path d="M44 63 L56 63" stroke="#78350F" strokeWidth="2.4" strokeLinecap="round" />
        </>
      );

    case 'sv-mad-chemist':
      return (
        <>
          {/* Hazmat hood & protective shoulders */}
          <path d="M16 100 C18 74 82 74 84 100 Z" fill={a} />
          <path d="M25 56 C25 22 75 22 75 56 L75 82 L25 82 Z" fill="#EAB308" />
          <circle cx="50" cy="53" r="16.5" fill={skin} />
          {/* Chemical safety goggles */}
          <rect x="33" y="44" width="15" height="11" rx="4" fill="#0F172A" stroke={s} strokeWidth="2.2" />
          <rect x="52" y="44" width="15" height="11" rx="4" fill="#0F172A" stroke={s} strokeWidth="2.2" />
          <line x1="48" y1="49" x2="52" y2="49" stroke={s} strokeWidth="2.5" />
          <circle cx="40.5" cy="49.5" r="2.2" fill={s} />
          <circle cx="59.5" cy="49.5" r="2.2" fill={s} />
          {/* Respirator mask + gloves hint */}
          <rect x="39" y="59" width="22" height="13" rx="6" fill="#334155" />
          <circle cx="44" cy="66" r="3" fill={s} />
          <circle cx="56" cy="66" r="3" fill={s} />
        </>
      );

    case 'sv-undercover-cop':
      return (
        <>
          <path d="M16 100 C18 74 82 74 84 100 Z" fill="#475569" />
          <path d="M35 76 L50 93 L65 76 Z" fill="#1E293B" />
          {/* Shield badge pinned on chest */}
          <path d="M62 82 L71 84 L70 93 L66.5 96 L63 93 Z" fill={s} />
          <circle cx="50" cy="51" r="17.5" fill={skin} />
          <path d="M32 45 C35 30 65 30 68 45 C58 39 42 39 32 45 Z" fill="#0F172A" />
          <rect x="36" y="46" width="12" height="7.5" rx="2.5" fill="#0F172A" />
          <rect x="52" y="46" width="12" height="7.5" rx="2.5" fill="#0F172A" />
          <line x1="48" y1="49" x2="52" y2="49" stroke="#0F172A" strokeWidth="2" />
          <path d="M44 61 Q50 64 56 61" stroke="#7C4D34" strokeWidth="2.3" fill="none" strokeLinecap="round" />
        </>
      );

    case 'sv-street-gangster':
      return (
        <>
          <path d="M18 100 C20 76 80 76 82 100 Z" fill="#1F2937" />
          {/* Silver chain */}
          <path d="M36 79 Q50 93 64 79" stroke={a} strokeWidth="3.5" strokeDasharray="3 2" fill="none" />
          <circle cx="50" cy="52" r="17.5" fill={skin} />
          {/* Backward cap */}
          <path d="M32 44 C33 27 67 27 68 44 Z" fill={s} />
          <rect x="56" y="38" width="19" height="5.5" rx="2.5" fill="#C2410C" />
          {/* Lower bandana */}
          <path d="M33 56 L67 56 L63 72 L50 77 L37 72 Z" fill="#111827" />
          <circle cx="43.5" cy="50" r="2.2" fill="#111827" />
          <circle cx="56.5" cy="50" r="2.2" fill="#111827" />
        </>
      );

    case 'sv-heist-crew':
      return (
        <>
          {/* Crimson jumpsuit */}
          <path d="M16 100 C18 75 82 75 84 100 Z" fill={a} />
          <line x1="50" y1="77" x2="50" y2="100" stroke="#7F1D1D" strokeWidth="2.5" />
          {/* Hood */}
          <path d="M28 52 C28 24 72 24 72 52 L72 78 L28 78 Z" fill="#991B1B" />
          {/* Smooth generic blank oval mask (no copyrighted likeness) */}
          <ellipse cx="50" cy="52" rx="16.5" ry="20" fill={s} />
          <ellipse cx="43" cy="48" rx="3.2" ry="2.2" fill="#09090B" />
          <ellipse cx="57" cy="48" rx="3.2" ry="2.2" fill="#09090B" />
          <path d="M44 60 L56 60" stroke="#CBD5E1" strokeWidth="2" strokeLinecap="round" />
        </>
      );

    case 'sv-master-hacker':
      return (
        <>
          <path d="M16 100 C18 74 82 74 84 100 Z" fill="#0F172A" />
          <path d="M24 54 C24 22 76 22 76 54 L76 80 L24 80 Z" fill="#0B1320" />
          <circle cx="50" cy="52" r="16.5" fill={skin} opacity="0.88" />
          {/* Screen reflection glasses */}
          <rect x="33" y="45" width="15" height="10" rx="2" fill="#020617" stroke={a} strokeWidth="2" />
          <rect x="52" y="45" width="15" height="10" rx="2" fill="#020617" stroke={a} strokeWidth="2" />
          <line x1="36" y1="49" x2="44" y2="49" stroke={s} strokeWidth="1.8" />
          <line x1="36" y1="52" x2="41" y2="52" stroke={a} strokeWidth="1.5" />
          <line x1="55" y1="49" x2="63" y2="49" stroke={s} strokeWidth="1.8" />
          <line x1="55" y1="52" x2="61" y2="52" stroke={a} strokeWidth="1.5" />
        </>
      );

    case 'sv-spy':
      return (
        <>
          {/* Tuxedo & bowtie */}
          <path d="M16 100 C18 74 82 74 84 100 Z" fill="#090D16" />
          <path d="M39 76 L50 96 L61 76 Z" fill={s} />
          <polygon points="43,78 50,82 43,85" fill="#18181B" />
          <polygon points="57,78 50,82 57,85" fill="#18181B" />
          <circle cx="50" cy="52" r="17.5" fill={skin} />
          {/* Slick hair */}
          <path d="M32 45 C34 28 66 28 68 45 C60 39 40 39 32 45 Z" fill="#0F172A" />
          {/* Aviator shades */}
          <rect x="34" y="46" width="14" height="9" rx="3" fill="#090D16" stroke={a} strokeWidth="1.5" />
          <rect x="52" y="46" width="14" height="9" rx="3" fill="#090D16" stroke={a} strokeWidth="1.5" />
          <line x1="48" y1="49" x2="52" y2="49" stroke={a} strokeWidth="1.8" />
          <path d="M45 62 Q51 64 56 61" stroke="#7C4D34" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </>
      );

    case 'sv-noir-detective':
      return (
        <>
          {/* Rain lines */}
          <line x1="18" y1="22" x2="12" y2="38" stroke={s} strokeWidth="1.8" opacity="0.45" strokeLinecap="round" />
          <line x1="82" y1="20" x2="76" y2="36" stroke={s} strokeWidth="1.8" opacity="0.45" strokeLinecap="round" />
          {/* Upturned trench collar */}
          <path d="M16 100 C18 74 82 74 84 100 Z" fill="#27272A" />
          <path d="M27 78 L36 62 L50 78 L64 62 L73 78 Z" fill="#3F3F46" />
          {/* Rim-lit face */}
          <circle cx="50" cy="51" r="17" fill={skin} />
          <path d="M50 34 A17 17 0 0 1 50 68 L50 34 Z" fill="#09090B" opacity="0.32" />
          {/* Hat */}
          <ellipse cx="50" cy="39" rx="25" ry="4.5" fill="#18181B" />
          <path d="M33 39 C35 23 65 23 67 39 Z" fill="#18181B" />
          <circle cx="43" cy="51" r="2" fill={a} />
          <circle cx="57" cy="51" r="2" fill="#18181B" />
        </>
      );

    case 'sv-dragon-queen':
      return (
        <>
          {/* Ember sparks */}
          <circle cx="21" cy="30" r="2.3" fill={a} />
          <circle cx="79" cy="27" r="2" fill={a} />
          <circle cx="82" cy="54" r="1.7" fill="#FDE047" />
          {/* Cloak */}
          <path d="M16 100 C18 75 82 75 84 100 Z" fill="#7F1D1D" />
          {/* Silver hair + braids */}
          <circle cx="33" cy="60" r="7" fill={s} />
          <circle cx="67" cy="60" r="7" fill={s} />
          <circle cx="50" cy="53" r="17.5" fill={skin} />
          <path d="M31 49 C33 27 67 27 69 49 C60 40 40 40 31 49 Z" fill={s} />
          {/* Ember crown */}
          <polygon points="36,33 43,23 50,30 57,23 64,33" fill={a} />
          <circle cx="43.5" cy="53" r="2.2" fill="#334155" />
          <circle cx="56.5" cy="53" r="2.2" fill="#334155" />
          <path d="M45 62 Q50 65 55 62" stroke="#9A3412" strokeWidth="2.1" fill="none" strokeLinecap="round" />
        </>
      );

    case 'sv-medieval-knight':
      return (
        <>
          <path d="M16 100 C18 74 82 74 84 100 Z" fill="#334155" />
          {/* Heraldic shield corner */}
          <path d="M62 78 L80 78 L78 96 L70 100 L62 95 Z" fill={s} />
          {/* Steel helmet */}
          <path d="M27 52 C27 25 73 25 73 52 L70 76 C58 82 42 82 30 76 Z" fill={a} />
          <path d="M50 26 L50 79" stroke="#64748B" strokeWidth="2.5" />
          {/* Visor slit */}
          <rect x="33" y="47" width="34" height="7" rx="3" fill="#0F172A" />
          <line x1="39" y1="62" x2="61" y2="62" stroke="#475569" strokeWidth="2" strokeLinecap="round" />
          <line x1="42" y1="68" x2="58" y2="68" stroke="#475569" strokeWidth="2" strokeLinecap="round" />
        </>
      );

    case 'sv-space-marine':
      return (
        <>
          <path d="M14 100 C16 74 84 74 86 100 Z" fill="#1E293B" />
          <rect x="40" y="80" width="20" height="8" rx="3" fill={a} />
          {/* Heavy visor helmet */}
          <rect x="26" y="25" width="48" height="51" rx="22" fill={s} />
          <path d="M31 44 C31 36 69 36 69 44 L65 59 C56 62 44 62 35 59 Z" fill={a} />
          <path d="M36 44 Q45 40 58 43" stroke="#FFFFFF" strokeWidth="2.4" fill="none" strokeLinecap="round" opacity="0.65" />
          <rect x="43" y="64" width="14" height="6" rx="2" fill="#0F172A" />
        </>
      );

    case 'sv-cyberpunk-runner':
      return (
        <>
          <path d="M16 100 C18 75 82 75 84 100 Z" fill="#1E1B4B" />
          <path d="M32 76 L37 94 L63 94 L68 76" stroke={a} strokeWidth="2.5" fill="none" />
          <circle cx="50" cy="53" r="17.5" fill={skin} />
          {/* Asymmetric neon hair */}
          <path d="M29 52 C29 25 71 25 71 48 L60 40 L37 45 Z" fill={s} />
          {/* Glowing cyber visor */}
          <path d="M32 47 L68 45 L66 56 L34 55 Z" fill={a} />
          <line x1="36" y1="50" x2="62" y2="49" stroke="#FFFFFF" strokeWidth="1.8" opacity="0.85" />
          <path d="M44 63 L55 62" stroke="#9D174D" strokeWidth="2.2" strokeLinecap="round" />
        </>
      );

    case 'sv-zombie-survivor':
      return (
        <>
          <path d="M18 100 C20 75 80 75 82 100 Z" fill="#3F6212" />
          <circle cx="50" cy="54" r="17.5" fill={skin} />
          {/* Worn cap */}
          <path d="M32 45 C33 27 67 27 68 45 Z" fill={a} />
          <rect x="30" y="42" width="38" height="5" rx="2.5" fill="#C2410C" />
          {/* Bandage */}
          <rect x="52" y="56" width="11" height="5" rx="1.5" transform="rotate(-15 57 58)" fill="#F8FAFC" />
          <circle cx="43.5" cy="52" r="2.2" fill="#1A2E05" />
          <circle cx="56.5" cy="52" r="2.2" fill="#1A2E05" />
          <path d="M44 63 Q50 61 55 64" stroke="#365314" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </>
      );

    case 'sv-vampire':
      return (
        <>
          {/* High crimson-lined collar */}
          <polygon points="22,100 24,54 38,68 38,100" fill="#18181B" stroke={a} strokeWidth="2" />
          <polygon points="78,100 76,54 62,68 62,100" fill="#18181B" stroke={a} strokeWidth="2" />
          <path d="M32 100 C33 78 67 78 68 100 Z" fill="#18181B" />
          <circle cx="50" cy="52" r="17" fill={skin} />
          {/* Widow's peak hair */}
          <path d="M32 46 C34 27 66 27 68 46 L55 39 L50 45 L45 39 Z" fill="#09090B" />
          {/* Glowing ruby eyes */}
          <circle cx="43" cy="52" r="2.5" fill={a} />
          <circle cx="57" cy="52" r="2.5" fill={a} />
          {/* Subtle fang smile */}
          <path d="M44 63 L56 63" stroke="#18181B" strokeWidth="2" strokeLinecap="round" />
          <polygon points="45,63 47,63 46,66" fill="#FFFFFF" />
          <polygon points="53,63 55,63 54,66" fill="#FFFFFF" />
        </>
      );

    case 'sv-anime-ninja':
      return (
        <>
          <path d="M18 100 C20 75 80 75 82 100 Z" fill="#1E293B" />
          {/* Scarf */}
          <path d="M29 66 Q50 78 71 66 L76 84 L24 84 Z" fill={a} />
          <circle cx="50" cy="50" r="17" fill={skin} />
          {/* Spiky top hair */}
          <path d="M31 41 L37 25 L48 31 L56 22 L66 36 L69 44 Z" fill="#0F172A" />
          {/* Cloth headband with blank metal plate */}
          <rect x="32" y="38" width="36" height="8" rx="3" fill="#1E3A8A" />
          <rect x="42" y="39" width="16" height="6" rx="1.5" fill={s} />
          {/* Focused eyes */}
          <circle cx="43" cy="52" r="2.3" fill="#0F172A" />
          <circle cx="57" cy="52" r="2.3" fill="#0F172A" />
        </>
      );

    case 'sv-western-gunslinger':
      return (
        <>
          <path d="M16 100 C18 75 82 75 84 100 Z" fill="#78350F" />
          <circle cx="50" cy="54" r="17" fill={skin} />
          {/* Wide-brim desert hat */}
          <ellipse cx="50" cy="40" rx="28" ry="5.5" fill="#92400E" />
          <path d="M33 40 C35 23 65 23 67 40 Z" fill="#78350F" />
          <rect x="34" y="35" width="32" height="3.5" rx="1.5" fill={a} />
          {/* Bandana over lower face */}
          <path d="M33 57 L67 57 L63 74 L50 79 L37 74 Z" fill={s} />
          <circle cx="43" cy="51" r="2.2" fill="#1C1917" />
          <circle cx="57" cy="51" r="2.2" fill="#1C1917" />
        </>
      );

    default:
      return <circle cx="50" cy="50" r="22" fill={a} />;
  }
}

export const BuiltInAvatarSvg: React.FC<BuiltInAvatarSvgProps> = ({
  avatarId,
  className = 'w-full h-full',
  title,
}) => {
  const reactId = useId().replace(/:/g, '');
  const meta = getBuiltInAvatarMeta(avatarId);

  if (!meta) return null;

  const gradId = `av-bg-${reactId}`;
  const clipId = `av-clip-${reactId}`;

  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      role="img"
      aria-label={title || meta.name}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={meta.bgFrom} />
          <stop offset="100%" stopColor={meta.bgTo} />
        </linearGradient>
        <clipPath id={clipId}>
          <circle cx="50" cy="50" r="50" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <circle cx="50" cy="50" r="50" fill={`url(#${gradId})`} />
        <circle cx="32" cy="24" r="36" fill="#FFFFFF" opacity="0.06" />
        {renderArtwork(meta, reactId)}
      </g>
    </svg>
  );
};
