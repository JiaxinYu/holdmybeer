---
name: hybrid-video-localization
description: >-
  End-to-end runbook for converting a source-language product or demo video
  (standalone MP4 or embedded inside a Google Drive PPTX) into a polished
  30-second English commercial video combining cropped original UI footage,
  photorealistic AI-generated B-roll (Gemini Omni / Veo / Kling), studio-grade
  English voiceover (Google AI Studio Gemini TTS / ElevenLabs / Azure Neural TTS),
  and frame-accurate FFmpeg assembly with multimodal QA.
---

# Hybrid AI Video Localization & Commercial Cut Skill

Use this skill when transforming a Chinese (or non-English) product/demo video into a short, broadcast-quality English commercial video that **retains key original footage (e.g., dashboards, metrics, product UI)** while **replacing dense text or weak segments with photorealistic AI-generated live-action B-roll and synced English voiceover**.

---

## Core Design Principles

1. **Right-size the automation**:
   - For **1–5 hero videos (30–60s)**: Use a **Human-in-the-Loop Hybrid Workflow** (Agent orchestrates extraction, scripting, reverse-prompting, TTS/video generation, FFmpeg assembly, and VLM QA; human handles auth/downloads and final sign-off).
   - For **batch production**: Wrap each stage around a single `timeline.json` manifest with two mandatory human checkpoints: *(A) English storyboard approval* and *(B) keyframe visual approval*.
2. **Audio-first, frame-synced**: Always generate English narration first (or detect exact sentence boundaries with FFmpeg `silencedetect`), then lock each visual cut to its spoken sentence. Never force dense Chinese translations into fixed English slots.
3. **30-second commercial word budget**: Strictly **60–75 English words** total (2.0–2.5 words/sec) for punchy commercial cadence with room for natural SFX.
4. **Protect product fidelity**: Never ask AI video models to freely invent real product hardware/logos. Keep original footage (or first-frame-locked I2V) for hero product/UI shots; use AI video for **context, shop-floor/lifestyle B-roll, inspection stations, and over-the-shoulder environments**.

---

## Phase 1: Source Ingestion & Audit

### 1.1 Extracting Embedded Video from Google Drive `.pptx`
When the source is a Google Drive PowerPoint link (`https://docs.google.com/presentation/d/<FILE_ID>/edit?...`):
1. Check connected accounts via `list_plugin_accounts`, then inspect metadata via `gdrive readonly info <FILE_ID>`.
2. Download binary `.pptx` via `gdrive readonly download <FILE_ID> --out deck.pptx`.
3. Unzip `.pptx` (standard ZIP archive; on Windows without Python, use PowerShell `[System.IO.Compression.ZipFile]::ExtractToDirectory`).
4. Map slide order via `ppt/presentation.xml` + `ppt/_rels/presentation.xml.rels`, then inspect `ppt/slides/_rels/slide<N>.xml.rels` to identify the exact embedded video (`ppt/media/media<X>.mp4`) and any speaker notes.

### 1.2 Multimodal Video & Audio Inspection
1. Inspect the extracted `.mp4` directly via `read_file` to transcribe every burned-in subtitle, chapter header, on-screen UI element, and visual defect (e.g., `Activate Windows` / `啟用 Windows` watermarks).
2. Verify whether the audio track contains narration or is silent (using `ffprobe` / `ffmpeg` `volumedetect`, or Windows Media Foundation PCM decode if FFmpeg is not yet installed).

---

## Phase 2: 30-Second Hybrid Storyboard Design

Structure a 30-second B2B/product promo into **6 beats (4–6 seconds each)**:

| Beat | Window | Source | Role |
| :--- | :--- | :--- | :--- |
| **S1** | `00:00–00:04` | **AI Live-Action** | High-impact visual hook (hero environment / core process) + opening title |
| **S2** | `00:04–00:10` | **Kept Original (Cropped)** | Pillar 1 real software/metrics/gauges (2 quick 3s cuts) |
| **S3** | `00:10–00:15` | **AI Live-Action** | Physical bridge connecting software to real-world workflow/QC |
| **S4** | `00:15–00:20` | **Kept Original (Cropped)** | Pillar 2 analytics / charts / SPC curves (2 quick 2.5s cuts) |
| **S5** | `00:20–00:26` | **AI Live-Action** | Pillar 3 hero feature (e.g., over-the-shoulder AI assistant on dark laptop) |
| **S6** | `00:26–00:30` | **AI Wide Shot → End Card** | Wide establishing pull-back fading into brand end card |

### Handling Burned-in Foreign Subtitles & Watermarks
- **Bottom subtitles / top headers / corner watermarks**: Prefer **aspect-ratio-safe cropping (`iw*k : ih*k`)** into clean KPI/chart regions over heavy AI inpainting (zero blur artifacts).
- **Dense foreign text screens (e.g., chat logs, forms)**: Replace those seconds with photorealistic AI B-roll instead of trying to translate/inpaint dense screen text.

---

## Phase 3: Photorealistic AI Video Generation

### 3.1 Global Style Lock (Visual Continuity)
Define ONE shared optical & lighting profile and embed it into **every** AI clip prompt so all shots look filmed on the same camera and location:
```text
Shot on 35mm/50mm cinema lens, f/2.8, shallow depth of field, clean 4800K overhead lighting mixed with soft natural daylight, subtle handheld micro-shake, realistic specular highlights, slight motion blur, natural subtle film grain, authentic commercial documentary footage.
```

### 3.2 Six-Layer Photorealism Formula
`[Subject & Material Texture] + [Single Continuous 5–8s Physical Action] + [Environment & Depth] + [Camera Lens & Movement] + [Light Direction & Color Temp] + [Optical Imperfections]`

- **Avoid AI-isms**: Never use `hyper-realistic, 8K, masterpiece, unreal engine, cinematic lighting`.
- **Single-action rule**: One continuous physical motion per shot; never pack multi-step plots into one prompt.
- **Model selection**:
  - **Gemini Omni / Veo 3.1**: Exceptional for industrial machinery, metallic/liquid physics, architecture, dashboards, and object rigidity.
  - **Kling**: Strong for dynamic human movement and sweeping camera moves.

### 3.3 Critical Guardrails Learned in Production
- **Avoid explicit age + ethnicity + close-up human face wording** in Gemini Video prompts (e.g., `"32-year-old Indian... facial expression with realistic skin texture"`), which frequently triggers generic backend errors.
  - **High-pass-rate commercial alternatives**: Machinery macro shots, inspection workbench + tablet shots, over-the-shoulder supervisor perspectives (face turned away), and wide architectural gimbal pull-backs.
- **Built-in webview download caveat**: When delegating browser downloads (`DOWNLOAD_NEEDS_PERMISSION`), confirm files actually exist on disk before running FFmpeg. If the sandboxed webview does not persist them to `Downloads`, hand the user the exact chat URLs for 1-click download, then auto-match files by size and timestamp.

---

## Phase 4: Studio-Grade English Voiceover

### Recommended Channels
1. **Google AI Studio Speech Generation** (`https://aistudio.google.com/generate-speech`, `Gemini 3.8 Flash TTS`):
   - Zero extra signup if user already has a Google AI plan.
   - Recommended corporate male narrator voice: **`Charon`** (`Informative, Lower pitch`).
   - Add explicit **Style instructions**:
     ```text
     Read in a calm, confident, professional international corporate commercial narrator tone. Clear enunciation, steady moderate pace, natural brief pauses between each sentence so the full read lasts about 26 to 28 seconds.
     ```
2. **ElevenLabs** (best for ultra-expressive voice cloning or commercial presets).
3. **Microsoft Azure Neural TTS (`edge-tts`)**: Free, no-login fallback supporting per-sentence generation (`en-US-AndrewMultilingualNeural` / `en-US-AvaMultilingualNeural`).

---

## Phase 5: Frame-Accurate FFmpeg Assembly (Windows Runbook)

### 5.1 Tool Setup
Install FFmpeg on Windows cleanly if absent:
```powershell
winget install --id Gyan.FFmpeg.Essentials --exact --accept-source-agreements --accept-package-agreements --silent
```
Resolve `ffmpeg.exe` via `Get-Command ffmpeg` or fallback to `$env:LOCALAPPDATA\Microsoft\WinGet\Links\ffmpeg.exe`.

### 5.2 Per-Sentence Voiceover Alignment (Zero Drift)
1. Detect exact sentence boundaries in the generated `.wav`:
   ```powershell
   ffmpeg -i assets\vo_raw.wav -af "silencedetect=noise=-35dB:d=0.45" -f null -
   ```
2. Split the VO into `N` sentence streams with `asplit`, trim each sentence to its detected `[start, end]`, apply gentle pitch-preserving `atempo=1.10..1.14` if total speech exceeds 30s, and place each sentence at its exact scene timestamp via `adelay=<ms>|<ms>`.
3. Apply broadcast voice polish: `highpass=f=80,acompressor=threshold=-16dB:ratio=2.5:attack=10:release=120`.
4. **No-BGM clean mix**: Duck AI clips' native ambient SFX (machinery, chimes, typing) to `volume=0.18` with smooth `afade` transitions, mix under VO via `amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95`.

### 5.3 Video Polish & Windows FFmpeg Gotchas
- **Match native frame rate**: Keep `fps=24` when source and AI clips are 24fps to avoid judder; always add `setsar=1` after `scale`.
- **Aspect-ratio-safe UI cropping**: Use identical ratios `crop=iw*k:ih*k:iw*x:ih*y` OR `scale=1920:1080:force_original_aspect_ratio=decrease` + matching-color `pad` (e.g., white pad for white charts). Keep `y + h < 0.80` to stay cleanly above bottom-right Windows activation watermarks.
- **Unify optical fingerprint**: Add subtle film grain (`noise=alls=3:allf=t`) across AI clips so they blend organically.
- **`drawtext` on Windows**:
  - Use `h` (NOT `ih`!) inside `drawtext` expressions (`ih` works only in `drawbox`/`crop`).
  - Escape font path drive colons as `C\:/Windows/Fonts/segoeuib.ttf`.
  - Strip `\r\n` from multiline PowerShell filter strings (`$filter -replace "\r?\n", ""`) before invoking `ffmpeg`.
- **Export companion `.srt`**: Write a matching `subtitles_en.srt` aligned to the exact `adelay` timestamps.

---

## Phase 6: Multimodal Visual & Audio QA Loop

Never deliver the first render unverified:
1. Read the rendered output `.mp4` directly using `read_file`.
2. Inspect every second for:
   - Unwanted slivers of source-language headers or OS watermarks (`啟用 Windows`).
   - Aspect-ratio distortion or clipped text in lower-thirds / end cards.
   - Audio-visual alignment (confirm each spoken phrase lands squarely on its corresponding visual cut and fades cleanly before the final frame).
3. If any crop or timing defect appears, adjust coordinates/timestamps in `build_rough_cut.ps1`, re-render (~20s), and verify once more before final handoff.

---

## Reusable Project Folder Template

```text
<project-name>/
├── assets/
│   ├── original_media1.mp4   # Source video
│   ├── s1.mp4 ... s6.mp4     # Photorealistic AI B-roll clips
│   └── vo_raw.wav            # Generated English narration
├── output/
│   └── final_30s_vo.mp4      # Verified 1080p master
├── build_rough_cut.ps1       # Deterministic FFmpeg assembly script
└── subtitles_en.srt          # Frame-accurate English subtitles
```
