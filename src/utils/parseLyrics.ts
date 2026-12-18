import type { AlignedLyricLine, AlignmentDataItem, RawLyricsFile } from '../types/library';

export interface LyricSyllable {
  text: string;
  start_s: number;
  end_s: number;
}

export interface LyricWordGroup {
  hasLeadingSpace: boolean;
  syllables: LyricSyllable[];
  start_s: number;
  end_s: number;
}

export interface ParsedLyricLine {
  id: number;
  text: string;
  start_s: number;
  end_s: number;
  section?: string;
  stanzaBreakBefore: boolean;
  syllables: LyricSyllable[];
  wordGroups: LyricWordGroup[];
}

export interface ParsedLyrics {
  lines: ParsedLyricLine[];
  hasSyllableTiming: boolean;
}

function groupSyllablesIntoWords(syllables: LyricSyllable[]): LyricWordGroup[] {
  const groups: LyricWordGroup[] = [];

  for (const syl of syllables) {
    if (!syl.text) continue;
    const startsWithSpace = /^\s/.test(syl.text);
    const trimmedLeading = syl.text.replace(/^\s+/, '');

    if (groups.length === 0 || startsWithSpace) {
      const cleanSyl: LyricSyllable = {
        text: trimmedLeading,
        start_s: syl.start_s,
        end_s: Math.max(syl.end_s, syl.start_s),
      };
      groups.push({
        hasLeadingSpace: groups.length > 0 && startsWithSpace,
        syllables: [cleanSyl],
        start_s: cleanSyl.start_s,
        end_s: cleanSyl.end_s,
      });
    } else {
      const current = groups[groups.length - 1];
      const cleanSyl: LyricSyllable = {
        text: syl.text,
        start_s: syl.start_s,
        end_s: Math.max(syl.end_s, syl.start_s),
      };
      current.syllables.push(cleanSyl);
      current.end_s = Math.max(current.end_s, cleanSyl.end_s);
    }
  }

  return groups;
}

interface ExtractedMarker {
  label?: string;
  start_s: number;
  stanzaBreakAfter?: boolean;
  end_s: number;
}

function extractMarkersFromAlignmentData(alignmentData?: AlignmentDataItem[]): ExtractedMarker[] {
  if (!Array.isArray(alignmentData) || alignmentData.length === 0) return [];
  const markers: ExtractedMarker[] = [];

  for (const item of alignmentData) {
    const raw = item.word ?? '';
    const sectionMatch = /\[([^\]]+)\]/.exec(raw);
    const hasDoubleNewline = /\n\s*\n/.test(raw);
    if (sectionMatch || hasDoubleNewline) {
      markers.push({
        label: sectionMatch ? sectionMatch[1].trim() : undefined,
        start_s: item.start_s,
        end_s: item.end_s,
        stanzaBreakAfter: hasDoubleNewline,
      });
    }
  }
  return markers;
}

function parseFromAlignedLyrics(
  alignedLyrics: AlignedLyricLine[],
  alignmentData?: AlignmentDataItem[]
): ParsedLyrics {
  const markers = extractMarkersFromAlignmentData(alignmentData);
  const sectionMarkers = markers.filter((m) => Boolean(m.label));
  const usedSections = new Set<number>();
  let hasSyllableTiming = false;

  const lines: ParsedLyricLine[] = alignedLyrics
    .filter((line) => typeof line.text === 'string' && line.text.trim().length > 0)
    .map((line, index) => {
      const rawWords = Array.isArray(line.words) && line.words.length > 0 ? line.words : null;
      if (rawWords) hasSyllableTiming = true;

      const syllables: LyricSyllable[] = rawWords
        ? rawWords.map((w) => ({
            text: w.text,
            start_s: w.start_s,
            end_s: Math.max(w.end_s, w.start_s),
          }))
        : [
            {
              text: line.text.trim(),
              start_s: line.start_s,
              end_s: Math.max(line.end_s, line.start_s),
            },
          ];

      // Find matching section header from alignmentData closest to this line's start_s
      let matchedSection: string | undefined;
      let bestIdx = -1;
      let bestDist = Infinity;

      for (let i = 0; i < sectionMarkers.length; i++) {
        if (usedSections.has(i)) continue;
        const m = sectionMarkers[i];
        const dist = Math.abs(m.start_s - line.start_s);
        if (dist < 1.5 && dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }

      if (bestIdx !== -1) {
        usedSections.add(bestIdx);
        matchedSection = sectionMarkers[bestIdx].label;
      }

      return {
        id: index,
        text: line.text.trim(),
        start_s: line.start_s,
        end_s: Math.max(line.end_s, line.start_s),
        section: matchedSection,
        stanzaBreakBefore: Boolean(matchedSection && index > 0),
        syllables,
        wordGroups: groupSyllablesIntoWords(syllables),
      };
    });

  // Also flag stanza breaks when there's a noticeable instrumental pause (>= 4s) between lines
  for (let i = 1; i < lines.length; i++) {
    const gap = lines[i].start_s - lines[i - 1].end_s;
    if (gap >= 4.0) {
      lines[i].stanzaBreakBefore = true;
    }
  }

  return { lines, hasSyllableTiming };
}

function parseFromAlignmentDataOnly(alignmentData: AlignmentDataItem[]): ParsedLyrics {
  const lines: ParsedLyricLine[] = [];
  let currentSyllables: LyricSyllable[] = [];
  let pendingSection: string | undefined;
  let pendingStanzaBreak = false;

  const flushLine = () => {
    if (currentSyllables.length === 0) return;
    const text = currentSyllables
      .map((s) => s.text)
      .join('')
      .trim();
    if (text.length > 0) {
      const start_s = currentSyllables[0].start_s;
      const end_s = Math.max(
        start_s,
        currentSyllables[currentSyllables.length - 1].end_s
      );
      lines.push({
        id: lines.length,
        text,
        start_s,
        end_s,
        section: pendingSection,
        stanzaBreakBefore: pendingStanzaBreak || Boolean(pendingSection && lines.length > 0),
        syllables: currentSyllables,
        wordGroups: groupSyllablesIntoWords(currentSyllables),
      });
      pendingSection = undefined;
      pendingStanzaBreak = false;
    }
    currentSyllables = [];
  };

  for (const item of alignmentData) {
    let raw = item.word ?? '';
    const sectionMatch = /\[([^\]]+)\]/.exec(raw);
    if (sectionMatch) {
      flushLine();
      pendingSection = sectionMatch[1].trim();
      raw = raw.replace(/\[[^\]]+\]\s*/, '');
    }

    const endsWithDoubleNewline = /\n\s*\n\s*$/.test(raw);
    const endsWithNewline = /\n\s*$/.test(raw);
    const cleanWord = raw.replace(/\r?\n/g, '').trimEnd();

    if (cleanWord.trim().length > 0) {
      const prefixSpace = currentSyllables.length > 0 ? ' ' : '';
      currentSyllables.push({
        text: prefixSpace + cleanWord.trimStart(),
        start_s: item.start_s,
        end_s: Math.max(item.end_s, item.start_s),
      });
    }

    if (endsWithNewline) {
      flushLine();
      if (endsWithDoubleNewline) {
        pendingStanzaBreak = true;
      }
    }
  }

  flushLine();
  return { lines, hasSyllableTiming: lines.length > 0 };
}

export function parseLyricsJson(raw: RawLyricsFile | null | undefined): ParsedLyrics {
  if (!raw) return { lines: [], hasSyllableTiming: false };

  if (Array.isArray(raw.alignedLyrics) && raw.alignedLyrics.length > 0) {
    return parseFromAlignedLyrics(raw.alignedLyrics, raw.alignmentData);
  }

  if (Array.isArray(raw.alignmentData) && raw.alignmentData.length > 0) {
    return parseFromAlignmentDataOnly(raw.alignmentData);
  }

  return { lines: [], hasSyllableTiming: false };
}

/**
 * Determine which line index is active at `timeSec` (with a small anticipation window
 * so the line focuses crisply right as the vocalist enters).
 */
export function findActiveLineIndex(lines: ParsedLyricLine[], timeSec: number): number {
  if (lines.length === 0) return -1;

  // Before the first lyric starts (allow 0.25s lead-in)
  if (timeSec < lines[0].start_s - 0.25) {
    return -1;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1];
    const effectiveStart = line.start_s - 0.12;
    const effectiveEnd = next
      ? Math.min(line.end_s + 0.65, next.start_s - 0.12)
      : line.end_s + 1.5;

    if (timeSec >= effectiveStart && timeSec <= effectiveEnd) {
      return i;
    }

    if (next && timeSec > effectiveEnd && timeSec < next.start_s - 0.12) {
      // In an instrumental gap between lines: if gap is long (>= 3s), return -1 to show interlude dots
      const gap = next.start_s - line.end_s;
      return gap >= 3.0 ? -1 : i;
    }
  }

  // After the last line
  const last = lines[lines.length - 1];
  if (timeSec > last.end_s + 1.5) {
    return -1;
  }
  return lines.length - 1;
}

export interface InterludeState {
  active: boolean;
  progress: number; // 0..1
  nextLineIndex: number;
  remainingSec: number;
}

export function getInterludeState(lines: ParsedLyricLine[], timeSec: number): InterludeState | null {
  if (lines.length === 0) return null;

  // Intro before first lyric
  if (lines[0].start_s >= 2.2 && timeSec < lines[0].start_s - 0.15) {
    const start = 0;
    const end = lines[0].start_s - 0.15;
    const progress = Math.max(0, Math.min(1, (timeSec - start) / Math.max(0.1, end - start)));
    return {
      active: true,
      progress,
      nextLineIndex: 0,
      remainingSec: Math.max(0, lines[0].start_s - timeSec),
    };
  }

  for (let i = 0; i < lines.length - 1; i++) {
    const currEnd = lines[i].end_s + 0.65;
    const nextStart = lines[i + 1].start_s - 0.12;
    const gap = lines[i + 1].start_s - lines[i].end_s;

    if (gap >= 3.0 && timeSec > currEnd && timeSec < nextStart) {
      const progress = Math.max(0, Math.min(1, (timeSec - currEnd) / Math.max(0.1, nextStart - currEnd)));
      return {
        active: true,
        progress,
        nextLineIndex: i + 1,
        remainingSec: Math.max(0, lines[i + 1].start_s - timeSec),
      };
    }
  }

  return null;
}
