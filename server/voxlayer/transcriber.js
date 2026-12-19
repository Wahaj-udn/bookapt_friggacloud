import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import Config from '../config/index.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WHISPER_WORKER_PATH = path.join(__dirname, 'whisper_worker.py');

/**
 * Local Faster-Whisper transcription — invokes self-contained
 * `server/voxlayer/whisper_worker.py` via child_process.
 * Preserves CUDA DLL setup, CPU int8 fallback, and exact output format.
 */

export function transcriptPathForRecording(recordingFile, transcriptDir) {
  const stem = path.basename(recordingFile, path.extname(recordingFile));
  return path.join(transcriptDir, `${stem}.txt`);
}

export async function transcribe(recordingFile) {
  const transcriptDir = path.resolve(
    Config.dataPath('VOXLAYER_WHISPER_TRANSCRIPT_DIR', 'whisper_transcript')
  );
  const resolvedRecording = path.resolve(recordingFile);
  fs.mkdirSync(transcriptDir, { recursive: true });

  if (!fs.existsSync(resolvedRecording)) {
    throw new Error(`Recording not found: ${resolvedRecording}`);
  }

  const outputFile = transcriptPathForRecording(resolvedRecording, transcriptDir);
  if (fs.existsSync(outputFile)) {
    return outputFile;
  }

  const env = {
    ...process.env,
    VOXLAYER_WHISPER_MODEL: Config.WHISPER_MODEL,
    VOXLAYER_WHISPER_DEVICE: Config.WHISPER_DEVICE,
    VOXLAYER_WHISPER_COMPUTE_TYPE: Config.WHISPER_COMPUTE_TYPE,
    VOXLAYER_WHISPER_LANGUAGE: Config.WHISPER_LANGUAGE,
    VOXLAYER_WHISPER_FALLBACK_TO_CPU: Config.WHISPER_FALLBACK_TO_CPU ? 'true' : 'false',
  };

  const { stdout } = await execFileAsync(
    Config.PYTHON_BIN,
    [WHISPER_WORKER_PATH, resolvedRecording, outputFile],
    { env, timeout: 300_000 }
  );

  const printedPath = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .pop();

  return printedPath || outputFile;
}

export default { transcribe, transcriptPathForRecording };
