import type { LyricLine } from '../types/aurix.ts';

export type IndicScript = 'telugu' | 'hindi' | 'tamil' | 'kannada' | 'latin' | 'other';

export interface TransliterationLineOutput {
  timeSeconds: number;
  original: string;
  latin: string;
}

interface ScriptSpec {
  id: Exclude<IndicScript, 'latin' | 'other'>;
  start: number;
  end: number;
  virama: string;
  anusvara: string;
  chandrabindu?: string;
  visarga: string;
  nukta?: string;
  vowels: Record<string, string>;
  matras: Record<string, string>;
  consonants: Record<string, string>;
  nuktaConsonants?: Record<string, string>;
  digits?: Record<string, string>;
}

const DEVANAGARI_SPEC: ScriptSpec = {
  id: 'hindi',
  start: 0x0900,
  end: 0x097f,
  virama: '\u094d',
  anusvara: '\u0902',
  chandrabindu: '\u0901',
  visarga: '\u0903',
  nukta: '\u093c',
  vowels: {
    अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri',
    ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e',
  },
  matras: {
    '\u093e': 'aa', '\u093f': 'i', '\u0940': 'ee', '\u0941': 'u', '\u0942': 'oo',
    '\u0943': 'ri', '\u0947': 'e', '\u0948': 'ai', '\u094b': 'o', '\u094c': 'au',
    '\u0945': 'e', '\u0949': 'o',
  },
  consonants: {
    क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'ng',
    च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'ny',
    ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
    त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', ऩ: 'n',
    प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm',
    य: 'y', र: 'r', ऱ: 'r', ल: 'l', ळ: 'l', व: 'v',
    श: 'sh', ष: 'sh', स: 's', ह: 'h',
    क़: 'q', ख़: 'kh', ग़: 'gh', ज़: 'z', ड़: 'r', ढ़: 'rh', फ़: 'f', य़: 'y',
  },
  nuktaConsonants: {
    क: 'q', ख: 'kh', ग: 'gh', ज: 'z', ड: 'r', ढ: 'rh', फ: 'f', य: 'y',
  },
  digits: {
    '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
    '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
  },
};

const TELUGU_SPEC: ScriptSpec = {
  id: 'telugu',
  start: 0x0c00,
  end: 0x0c7f,
  virama: '\u0c4d',
  anusvara: '\u0c02',
  chandrabindu: '\u0c01',
  visarga: '\u0c03',
  vowels: {
    అ: 'a', ఆ: 'aa', ఇ: 'i', ఈ: 'ee', ఉ: 'u', ఊ: 'oo', ఋ: 'ru',
    ఎ: 'e', ఏ: 'e', ఐ: 'ai', ఒ: 'o', ఓ: 'o', ఔ: 'au',
  },
  matras: {
    '\u0c3e': 'aa', '\u0c3f': 'i', '\u0c40': 'ee', '\u0c41': 'u', '\u0c42': 'oo',
    '\u0c43': 'ru', '\u0c46': 'e', '\u0c47': 'e', '\u0c48': 'ai',
    '\u0c4a': 'o', '\u0c4b': 'o', '\u0c4c': 'au',
  },
  consonants: {
    క: 'k', ఖ: 'kh', గ: 'g', ఘ: 'gh', ఙ: 'ng',
    చ: 'ch', ఛ: 'chh', జ: 'j', ఝ: 'jh', ఞ: 'ny',
    ట: 't', ఠ: 'th', డ: 'd', ఢ: 'dh', ణ: 'n',
    త: 't', థ: 'th', ద: 'd', ధ: 'dh', న: 'n',
    ప: 'p', ఫ: 'ph', బ: 'b', భ: 'bh', మ: 'm',
    య: 'y', ర: 'r', ఱ: 'r', ల: 'l', ళ: 'l', వ: 'v',
    శ: 'sh', ష: 'sh', స: 's', హ: 'h',
  },
  digits: {
    '౦': '0', '౧': '1', '౨': '2', '౩': '3', '౪': '4',
    '౫': '5', '౬': '6', '౭': '7', '౮': '8', '౯': '9',
  },
};

const TAMIL_SPEC: ScriptSpec = {
  id: 'tamil',
  start: 0x0b80,
  end: 0x0bff,
  virama: '\u0bcd',
  anusvara: '\u0b82',
  visarga: '\u0b83',
  vowels: {
    அ: 'a', ஆ: 'aa', இ: 'i', ஈ: 'ee', உ: 'u', ஊ: 'oo',
    எ: 'e', ஏ: 'e', ஐ: 'ai', ஒ: 'o', ஓ: 'o', ஔ: 'au',
  },
  matras: {
    '\u0bbe': 'aa', '\u0bbf': 'i', '\u0bc0': 'ee', '\u0bc1': 'u', '\u0bc2': 'oo',
    '\u0bc6': 'e', '\u0bc7': 'e', '\u0bc8': 'ai',
    '\u0bca': 'o', '\u0bcb': 'o', '\u0bcc': 'au',
  },
  consonants: {
    க: 'k', ங: 'ng', ச: 'ch', ஜ: 'j', ஞ: 'ny',
    ட: 't', ண: 'n', த: 'th', ந: 'n', ன: 'n',
    ப: 'p', ம: 'm', ய: 'y', ர: 'r', ற: 'r',
    ல: 'l', ள: 'l', ழ: 'zh', வ: 'v',
    ஶ: 'sh', ஷ: 'sh', ஸ: 's', ஹ: 'h',
  },
  digits: {
    '௦': '0', '௧': '1', '௨': '2', '௩': '3', '௪': '4',
    '௫': '5', '௬': '6', '௭': '7', '௮': '8', '௯': '9',
  },
};

const KANNADA_SPEC: ScriptSpec = {
  id: 'kannada',
  start: 0x0c80,
  end: 0x0cff,
  virama: '\u0ccd',
  anusvara: '\u0c82',
  visarga: '\u0c83',
  vowels: {
    ಅ: 'a', ಆ: 'aa', ಇ: 'i', ಈ: 'ee', ಉ: 'u', ಊ: 'oo', ಋ: 'ru',
    ಎ: 'e', ಏ: 'e', ಐ: 'ai', ಒ: 'o', ಓ: 'o', ಔ: 'au',
  },
  matras: {
    '\u0cbe': 'aa', '\u0cbf': 'i', '\u0cc0': 'ee', '\u0cc1': 'u', '\u0cc2': 'oo',
    '\u0cc3': 'ru', '\u0cc6': 'e', '\u0cc7': 'e', '\u0cc8': 'ai',
    '\u0cca': 'o', '\u0ccb': 'o', '\u0ccc': 'au',
  },
  consonants: {
    ಕ: 'k', ಖ: 'kh', ಗ: 'g', ಘ: 'gh', ಙ: 'ng',
    ಚ: 'ch', ಛ: 'chh', ಜ: 'j', ಝ: 'jh', ಞ: 'ny',
    ಟ: 't', ಠ: 'th', ಡ: 'd', ಢ: 'dh', ಣ: 'n',
    ತ: 't', ಥ: 'th', ದ: 'd', ಧ: 'dh', ನ: 'n',
    ಪ: 'p', ಫ: 'ph', ಬ: 'b', ಭ: 'bh', ಮ: 'm',
    ಯ: 'y', ರ: 'r', ಱ: 'r', ಲ: 'l', ಳ: 'l', ವ: 'v',
    ಶ: 'sh', ಷ: 'sh', ಸ: 's', ಹ: 'h',
  },
  digits: {
    '೦': '0', '೧': '1', '೨': '2', '೩': '3', '೪': '4',
    '೫': '5', '೬': '6', '೭': '7', '೮': '8', '೯': '9',
  },
};

const ALL_SPECS: ScriptSpec[] = [DEVANAGARI_SPEC, TELUGU_SPEC, TAMIL_SPEC, KANNADA_SPEC];

export function detectIndicScript(text: string): IndicScript {
  const counts: Record<Exclude<IndicScript, 'other'>, number> = {
    telugu: 0,
    hindi: 0,
    tamil: 0,
    kannada: 0,
    latin: 0,
  };
  let otherNonAscii = 0;

  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0x0c00 && code <= 0x0c7f) counts.telugu += 1;
    else if (code >= 0x0900 && code <= 0x097f) counts.hindi += 1;
    else if (code >= 0x0b80 && code <= 0x0bff) counts.tamil += 1;
    else if (code >= 0x0c80 && code <= 0x0cff) counts.kannada += 1;
    else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) counts.latin += 1;
    else if (code > 127) otherNonAscii += 1;
  }

  const indicEntries: Array<[Exclude<IndicScript, 'latin' | 'other'>, number]> = [
    ['telugu', counts.telugu],
    ['hindi', counts.hindi],
    ['tamil', counts.tamil],
    ['kannada', counts.kannada],
  ];
  indicEntries.sort((a, b) => b[1] - a[1]);
  if (indicEntries[0][1] > 0) {
    return indicEntries[0][0];
  }
  if (otherNonAscii > counts.latin && otherNonAscii > 3) {
    return 'other';
  }
  return 'latin';
}

export function hasNonLatinScript(text: string): boolean {
  const script = detectIndicScript(text);
  return script !== 'latin';
}

function findSpecForChar(ch: string): ScriptSpec | null {
  const code = ch.charCodeAt(0);
  for (const spec of ALL_SPECS) {
    if (code >= spec.start && code <= spec.end) {
      return spec;
    }
  }
  return null;
}

function isWordBoundaryChar(ch: string | undefined): boolean {
  if (!ch) return true;
  return /[\s,.;:!?'"()[\]{}\-–—/\\|।॥]/.test(ch);
}

/**
 * Transliterates a single line of Telugu, Hindi (Devanagari), Tamil, or Kannada
 * text into readable Romanized English letters (strictly phonetic transliteration,
 * never translation), keeping punctuation and mixed Latin words untouched.
 */
export function transliterateIndicText(input: string): string {
  if (!input) return '';
  let out = '';
  const chars = Array.from(input);
  let i = 0;

  while (i < chars.length) {
    const ch = chars[i];
    const spec = findSpecForChar(ch);
    if (!spec) {
      out += ch === '।' || ch === '॥' ? '.' : ch;
      i += 1;
      continue;
    }

    // Handle digits
    if (spec.digits && spec.digits[ch]) {
      out += spec.digits[ch];
      i += 1;
      continue;
    }

    // Handle independent vowels
    if (spec.vowels[ch]) {
      out += spec.vowels[ch];
      i += 1;
      continue;
    }

    // Handle consonants (+ optional nukta, virama, or vowel matra)
    if (spec.consonants[ch]) {
      let base = spec.consonants[ch];
      let nextIdx = i + 1;

      if (spec.nukta && chars[nextIdx] === spec.nukta) {
        if (spec.nuktaConsonants && spec.nuktaConsonants[ch]) {
          base = spec.nuktaConsonants[ch];
        }
        nextIdx += 1;
      }

      const nextChar = chars[nextIdx];
      if (nextChar === spec.virama) {
        out += base;
        i = nextIdx + 1;
        continue;
      }

      if (nextChar && spec.matras[nextChar]) {
        out += base + spec.matras[nextChar];
        i = nextIdx + 1;
        continue;
      }

      // Inherent 'a' vowel — for Hindi word-final bare consonants, apply natural schwa deletion
      // when preceded by another consonant/vowel inside a multi-letter word.
      const atWordEnd = isWordBoundaryChar(nextChar);
      const prevSpec = i > 0 ? findSpecForChar(chars[i - 1]) : null;
      const dropFinalSchwa =
        spec.id === 'hindi' &&
        atWordEnd &&
        Boolean(prevSpec) &&
        chars[i - 1] !== spec.virama;

      out += dropFinalSchwa ? base : `${base}a`;
      i = nextIdx;
      continue;
    }

    // Handle anusvara / chandrabindu / visarga
    if (ch === spec.anusvara || (spec.chandrabindu && ch === spec.chandrabindu)) {
      const next = chars[i + 1];
      // Before p/b/m, 'm' sounds more natural; otherwise 'n'
      const nextCons = next ? spec.consonants[next] : '';
      out += nextCons && /^[pbm]/.test(nextCons) ? 'm' : 'n';
      i += 1;
      continue;
    }
    if (ch === spec.visarga) {
      out += 'h';
      i += 1;
      continue;
    }

    // Fallback for any standalone matra or modifier
    if (spec.matras[ch]) {
      out += spec.matras[ch];
    }
    i += 1;
  }

  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

/**
 * Line-aligned rule-based transliteration preserving exact timestamps and line count.
 */
export function transliterateLyricLinesRuleBased(lines: LyricLine[]): {
  sourceScript: IndicScript;
  lines: TransliterationLineOutput[];
} {
  const joined = lines.map((l) => l.text).join('\n');
  const sourceScript = detectIndicScript(joined);
  const mapped: TransliterationLineOutput[] = lines.map((line) => ({
    timeSeconds: line.timeSeconds,
    original: line.text,
    latin: sourceScript === 'latin' ? line.text : transliterateIndicText(line.text),
  }));
  return { sourceScript, lines: mapped };
}
