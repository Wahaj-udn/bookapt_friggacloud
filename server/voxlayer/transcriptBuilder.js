import fs from 'fs';
import path from 'path';
import Config from '../config/index.js';

/**
 * Align Whisper segments with the live conversation log to produce a
 * speaker-labeled final transcript.
 * Direct port of bookapt/transcript_builder.py.
 */

const WHISPER_SEGMENT_RE =
  /^\[(?<start>\d{2}:\d{2}:\d{2}\.\d{3})\s*->\s*(?<end>\d{2}:\d{2}:\d{2}\.\d{3})\]\s*(?<text>.+)$/;
const CONVERSATION_LINE_RE =
  /^(?:\[(?<start>[\d.]+)-(?<end>[\d.]+)\]\s*)?(?<speaker>agent|user)>(?<text>.+)$/;

const AGENT_FILLER_PHRASES = new Set([
  'ok',
  'okay',
  'got it',
  'thanks',
  'thank you',
  'great',
  'no problem',
  'sounds good',
  'perfect',
  'understood',
]);

function parseHhmmssMs(text) {
  const [hh, mm, rest] = text.split(':');
  const [ss, ms] = rest.split('.');
  return Number(hh) * 3600 + Number(mm) * 60 + Number(ss) + Number(ms) / 1000.0;
}

function formatCompactSeconds(seconds) {
  const val = Math.max(0.0, seconds).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  return val || '0';
}

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isAgentFillerPhrase(text) {
  const norm = normalize(text);
  if (!norm || norm.split(' ').length > 6) return false;
  return AGENT_FILLER_PHRASES.has(norm);
}

/**
 * Gestalt-style similarity ratio matching Python's difflib.SequenceMatcher.ratio().
 */
export function sequenceMatcherRatio(a, b) {
  if (!a && !b) return 1.0;
  if (!a || !b) return 0.0;
  if (a === b) return 1.0;

  function longestCommonBlock(aStart, aEnd, bStart, bEnd) {
    let bestA = aStart;
    let bestB = bStart;
    let bestLen = 0;
    const dp = new Map();
    for (let i = aStart; i < aEnd; i += 1) {
      const nextDp = new Map();
      for (let j = bStart; j < bEnd; j += 1) {
        if (a[i] === b[j]) {
          const len = (dp.get(j - 1) || 0) + 1;
          nextDp.set(j, len);
          if (len > bestLen) {
            bestLen = len;
            bestA = i - len + 1;
            bestB = j - len + 1;
          }
        }
      }
      dp.clear();
      for (const [k, v] of nextDp.entries()) dp.set(k, v);
    }
    return [bestA, bestB, bestLen];
  }

  let matches = 0;
  const queue = [[0, a.length, 0, b.length]];
  while (queue.length > 0) {
    const [a0, a1, b0, b1] = queue.pop();
    const [i, j, k] = longestCommonBlock(a0, a1, b0, b1);
    if (k > 0) {
      matches += k;
      if (a0 < i && b0 < j) queue.push([a0, i, b0, j]);
      if (i + k < a1 && j + k < b1) queue.push([i + k, a1, j + k, b1]);
    }
  }
  return (2.0 * matches) / (a.length + b.length);
}

export function parseWhisperTranscript(filePath) {
  const header = [];
  const segments = [];
  const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);

  for (const line of lines) {
    const stripped = line.trim();
    const match = WHISPER_SEGMENT_RE.exec(stripped);
    if (!match) {
      if (stripped || segments.length === 0) {
        header.push(line);
      }
      continue;
    }
    segments.push({
      startS: parseHhmmssMs(match.groups.start),
      endS: parseHhmmssMs(match.groups.end),
      text: match.groups.text.trim(),
    });
  }
  return { header, segments };
}

export function parseConversationFile(filePath) {
  let callSid = null;
  const turns = [];
  const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);

  for (const raw of lines) {
    const stripped = raw.trim();
    if (!stripped) continue;
    if (stripped.startsWith('# call_sid=')) {
      callSid = stripped.split('=', 2)[1].trim() || callSid;
      continue;
    }
    const match = CONVERSATION_LINE_RE.exec(stripped);
    if (!match) continue;
    turns.push({
      speaker: match.groups.speaker,
      text: match.groups.text.trim(),
      startS: match.groups.start !== undefined ? Number(match.groups.start) : null,
      endS: match.groups.end !== undefined ? Number(match.groups.end) : null,
    });
  }
  return { callSid, turns };
}

export function findConversationForCall(callSid, conversationDir) {
  if (!fs.existsSync(conversationDir)) return null;
  const suffix = `_${callSid}.txt`;
  const candidates = fs
    .readdirSync(conversationDir)
    .filter((f) => f.endsWith(suffix))
    .map((f) => {
      const full = path.join(conversationDir, f);
      return { full, mtime: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);

  return candidates.length > 0 ? candidates[0].full : null;
}

function timeOverlapRatio(aStart, aEnd, bStart, bEnd) {
  const left = Math.max(aStart, bStart);
  const right = Math.min(aEnd, bEnd);
  if (right <= left) return 0.0;
  return (right - left) / Math.max(aEnd - aStart, 1e-6);
}

function chooseSpeaker(seg, turns, lastIndex, minScore, timeOffsetS) {
  if (isAgentFillerPhrase(seg.text)) {
    return ['agent', lastIndex];
  }

  const agentTimed = turns.filter(
    (t) => t.speaker === 'agent' && t.startS !== null && t.endS !== null
  );
  if (agentTimed.length > 0) {
    for (const turn of agentTimed) {
      const start = turn.startS + timeOffsetS;
      const end = turn.endS + timeOffsetS;
      const overlap = timeOverlapRatio(seg.startS, seg.endS, start, end);
      const mid = (seg.startS + seg.endS) / 2.0;
      if (overlap >= 0.25 || (start <= mid && mid <= end)) {
        return ['agent', lastIndex];
      }
    }
    return ['user', lastIndex];
  }

  const normSeg = normalize(seg.text);
  const startI = Math.max(0, lastIndex - 2);
  const endI = turns.length > 0 ? Math.min(turns.length, lastIndex + 12) : 0;
  let bestI = -1;
  let bestScore = 0.0;

  for (let i = startI; i < endI; i += 1) {
    const turn = turns[i];
    if (!turn.text) continue;
    let ratio = sequenceMatcherRatio(normSeg, normalize(turn.text));
    if (turn.startS !== null && turn.endS !== null) {
      ratio += 0.35 * timeOverlapRatio(seg.startS, seg.endS, turn.startS, turn.endS);
      const mid = (seg.startS + seg.endS) / 2.0;
      if (turn.startS <= mid && mid <= turn.endS) {
        ratio += 0.2;
      }
    }
    if (ratio > bestScore) {
      bestScore = ratio;
      bestI = i;
    }
  }

  if (bestI >= 0 && bestScore >= minScore) {
    return [turns[bestI].speaker, bestI];
  }

  for (const turn of turns) {
    if (turn.speaker !== 'agent' || turn.startS === null || turn.endS === null) continue;
    if (timeOverlapRatio(seg.startS, seg.endS, turn.startS, turn.endS) >= 0.25) {
      return ['agent', lastIndex];
    }
  }
  return ['user', lastIndex];
}

function mergeConsecutiveSameSpeaker(lines) {
  if (lines.length === 0) return [];
  const merged = [{ ...lines[0] }];
  for (const line of lines.slice(1)) {
    const prev = merged[merged.length - 1];
    if (line.speaker === prev.speaker) {
      prev.endS = Math.max(prev.endS, line.endS);
      prev.text = `${prev.text} ${line.text}`.trim();
    } else {
      merged.push({ ...line });
    }
  }
  return merged;
}

function estimateTimeOffsetSeconds(segments, turns) {
  const agentTurns = turns.filter((t) => t.speaker === 'agent' && t.startS !== null && t.text);
  if (agentTurns.length === 0 || segments.length === 0) return 0.0;

  const deltas = [];
  for (const turn of agentTurns) {
    const turnNorm = normalize(turn.text);
    let bestRatio = 0.0;
    let bestStart = null;
    for (const seg of segments) {
      const ratio = sequenceMatcherRatio(normalize(seg.text), turnNorm);
      if (ratio > bestRatio) {
        bestRatio = ratio;
        bestStart = seg.startS;
      }
    }
    if (bestStart !== null && bestRatio >= 0.55) {
      deltas.push(bestStart - Number(turn.startS));
    }
  }

  if (deltas.length === 0) return 0.0;
  deltas.sort((a, b) => a - b);
  const mid = Math.floor(deltas.length / 2);
  return deltas.length % 2 !== 0 ? deltas[mid] : (deltas[mid - 1] + deltas[mid]) / 2.0;
}

export function buildFinalTranscript(whisperPath, conversationPath, outputDir, minScore = 0.42) {
  const { header, segments } = parseWhisperTranscript(whisperPath);
  const { turns } = parseConversationFile(conversationPath);
  const timeOffsetS = estimateTimeOffsetSeconds(segments, turns);

  const resolvedOutputDir = path.resolve(outputDir);
  fs.mkdirSync(resolvedOutputDir, { recursive: true });
  const outputPath = path.join(resolvedOutputDir, path.basename(whisperPath));

  const lines = header.filter((h) => h.trim());
  lines.push(`conversation_source=${path.basename(conversationPath)}`);
  lines.push('');

  let lastIdx = 0;
  const finalLines = [];
  for (const seg of segments) {
    const [speaker, nextIdx] = chooseSpeaker(seg, turns, lastIdx, minScore, timeOffsetS);
    lastIdx = nextIdx;
    finalLines.push({ startS: seg.startS, endS: seg.endS, speaker, text: seg.text });
  }

  for (const item of mergeConsecutiveSameSpeaker(finalLines)) {
    lines.push(
      `[${formatCompactSeconds(item.startS)}-${formatCompactSeconds(item.endS)}] ${item.speaker}> ${item.text}`
    );
  }

  fs.writeFileSync(outputPath, lines.join('\n').trimEnd() + '\n', 'utf-8');
  return outputPath;
}

export function build(whisperFile, callSid, minScore = 0.42) {
  const conversationDir = path.resolve(
    Config.dataPath('VOXLAYER_CONVERSATION_DIR', 'conversation')
  );
  const outputDir = path.resolve(
    Config.dataPath('VOXLAYER_FINAL_TRANSCRIPT_DIR', 'final_transcript')
  );
  const conversationFile = findConversationForCall(callSid, conversationDir);
  if (!conversationFile) return null;
  return buildFinalTranscript(whisperFile, conversationFile, outputDir, minScore);
}

export default { build, buildFinalTranscript, sequenceMatcherRatio };

