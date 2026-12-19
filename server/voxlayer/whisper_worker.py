#!/usr/bin/env python3
"""Standalone local Faster-Whisper worker invoked by server/voxlayer/transcriber.js."""

import os
import sys
from pathlib import Path
from faster_whisper import WhisperModel

_DLL_DIR_HANDLES = []


def _truthy(value: str) -> bool:
    return str(value).strip().lower() in {"1", "true", "yes", "y", "on"}


def _configure_windows_cuda_dll_search_paths() -> None:
    if os.name != "nt":
        return
    site_packages = Path(sys.prefix) / "Lib" / "site-packages" / "nvidia"
    candidate_bins = [
        site_packages / "cublas" / "bin",
        site_packages / "cuda_nvrtc" / "bin",
        site_packages / "cuda_runtime" / "bin",
        site_packages / "cudnn" / "bin",
    ]
    for bin_dir in candidate_bins:
        if not bin_dir.exists():
            continue
        current_path = os.environ.get("PATH", "")
        bin_dir_str = str(bin_dir)
        if bin_dir_str.lower() not in current_path.lower():
            os.environ["PATH"] = f"{bin_dir_str};{current_path}" if current_path else bin_dir_str
        try:
            _DLL_DIR_HANDLES.append(os.add_dll_directory(bin_dir_str))
        except (AttributeError, FileNotFoundError, OSError):
            pass


def _format_timestamp(seconds: float) -> str:
    total_ms = int(max(0.0, seconds) * 1000)
    hours = total_ms // 3_600_000
    rem = total_ms % 3_600_000
    minutes = rem // 60_000
    rem = rem % 60_000
    secs = rem // 1000
    ms = rem % 1000
    return f"{hours:02}:{minutes:02}:{secs:02}.{ms:03}"


def transcribe(recording_file: Path, output_file: Path) -> Path:
    model_name = os.getenv("VOXLAYER_WHISPER_MODEL", "small")
    device = os.getenv("VOXLAYER_WHISPER_DEVICE", "cuda")
    compute_type = os.getenv("VOXLAYER_WHISPER_COMPUTE_TYPE", "float16")
    language = os.getenv("VOXLAYER_WHISPER_LANGUAGE", "en") or None
    fallback_to_cpu = _truthy(os.getenv("VOXLAYER_WHISPER_FALLBACK_TO_CPU", "true"))

    recording_file = recording_file.resolve()
    output_file.parent.mkdir(parents=True, exist_ok=True)
    if not recording_file.exists():
        raise FileNotFoundError(f"Recording not found: {recording_file}")

    if output_file.exists():
        return output_file

    _configure_windows_cuda_dll_search_paths()

    try:
        model = WhisperModel(model_name, device=device, compute_type=compute_type, cpu_threads=2, num_workers=1)
        segments, info = model.transcribe(
            str(recording_file), language=language, beam_size=5, vad_filter=True
        )
    except Exception as exc:
        err_lower = str(exc).lower()
        is_cuda_err = any(tok in err_lower for tok in ("cublas", "cudnn", "cuda", "dll"))
        is_mem_err = isinstance(exc, MemoryError) or "bad allocation" in err_lower or "memory" in err_lower

        if fallback_to_cpu and device.lower() == "cuda" and is_cuda_err:
            cpu_model = WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=2, num_workers=1)
            segments, info = cpu_model.transcribe(
                str(recording_file), language=language, beam_size=5, vad_filter=True
            )
        elif is_mem_err:
            segments, info = None, None
            for fallback_name in ("base", "tiny"):
                if fallback_name == model_name:
                    continue
                try:
                    print(
                        f"[whisper_worker] MemoryError on '{model_name}', retrying with '{fallback_name}' (int8)",
                        file=sys.stderr,
                    )
                    fb_model = WhisperModel(
                        fallback_name, device="cpu", compute_type="int8", cpu_threads=1, num_workers=1
                    )
                    segments, info = fb_model.transcribe(
                        str(recording_file), language=language, beam_size=3, vad_filter=True
                    )
                    break
                except MemoryError:
                    continue
            if segments is None:
                raise
        else:
            raise

    lines = [
        f"source={recording_file.name}",
        f"language={getattr(info, 'language', 'unknown')}",
        f"duration={getattr(info, 'duration', 'unknown')}",
        "",
    ]
    for segment in segments:
        start = _format_timestamp(float(segment.start))
        end = _format_timestamp(float(segment.end))
        text = (segment.text or "").strip()
        if text:
            lines.append(f"[{start} -> {end}] {text}")
    if len(lines) == 4:
        lines.append("[no speech recognized]")

    output_file.write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")
    return output_file


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit("Usage: whisper_worker.py <recording_file> <output_file>")
    result_path = transcribe(Path(sys.argv[1]), Path(sys.argv[2]))
    print(str(result_path))

