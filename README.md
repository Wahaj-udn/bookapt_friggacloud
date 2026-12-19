# BookApt.ai

**BookApt.ai** is an AI-powered appointment booking web application built on the **MERN stack** (`MongoDB`, `Express`, `React`, `Node.js`). It places real outbound phone calls to service providers (doctors, salons, mechanics, barbers, dentists, and more), negotiates available appointment times in real time using **Gemini Live** over **Twilio Media Streams**, checks conflicts against your **Google Calendar**, and delivers structured post-call summaries and WhatsApp notifications.

> **Demo & Submission Links**
> - **GitHub Repository:** https://github.com/Wahaj-udn/bookapt_friggacloud
> - **Live Demo / Walkthrough Video:** `<add-demo-video-link>`

---

## Features & Functionality

- **Provider Management:** Save, organize, and delete service providers with type, phone number (E.164), address, and custom notes passed to the AI caller.
- **Smart Appointment Requests:** Create booking requests with preferred and fallback time slots, appointment duration, reason/special instructions, and optional Google Calendar conflict checking within a configurable window (`today`, `tomorrow`, or `this_week`).
- **Real-Time AI Voice Negotiation:**
  - Dedicated WebSocket bridge connects **Twilio Media Streams** (8 kHz μ-law) directly to the **Gemini Live API** (16 kHz / 24 kHz PCM16) with live audio transcoding and resampling.
  - Deterministic `check_slot_fits` tool calling ensures the AI **never** guesses calendar availability — it validates every proposed slot against the booking deadline and cached Google Calendar busy blocks before accepting.
  - Live barge-in detection with configurable RMS threshold, consecutive-frame debounce, and cooldown prevents audio stutter during phone conversations.
- **Two-Call Hold & Approval Workflow:**
  - If a business proposes a slot outside the user's auto-accept rules, the call state transitions to `held_pending_approval` with no automatic timeout.
  - Users can **Approve & Call Back** or **Decline** from the web dashboard, or simply reply **`callback`** via WhatsApp to trigger an automated follow-up confirmation call.
- **Automated Post-Call Pipeline:**
  - Downloads completed Twilio call recordings and transcribes them locally with **Faster-Whisper** (with automatic `small` → `base` → `tiny` memory fallback and optional CUDA support).
  - Aligns speech-to-text segments with the live conversation log (`transcriptBuilder`), normalizes speaker tags and outcome labels via Gemini (`normalizer`), and extracts structured fields (`confirmedStart/End`, `heldOfferStart/End`, `priceMentioned`, `businessConditions`, and a plain-prose `summary`) via Gemini (`extractor`).
  - Persists full call history per booking in MongoDB, updates the negotiation state machine, sends a WhatsApp summary, and automatically writes confirmed bookings back to Google Calendar.
- **Retry Queue & Admin Endpoints:** Transient Gemini failures are retried with exponential backoff and a fallback model; failed post-call jobs are persisted in MongoDB and can be inspected/retried via `/admin/retry-queue` and `/admin/retry-pipeline`.
- **Google Calendar OAuth2 (PKCE):** Secure OAuth2 flow with CSRF `state` and PKCE `code_verifier` stored in MongoDB-backed Express sessions, plus persistent token storage and automatic refresh.
- **Live Call Status & Warm Editorial UI:** Responsive React frontend featuring a real-time polling call monitor (5-second interval with animated waveform), status badges, collapsible transcripts, and flash notifications.

---

## Technologies Used

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, Vite 6, React Router 7, CSS Custom Properties (Cormorant Garamond + Karla typography) |
| **Backend API** | Node.js (ESM), Express 4, `express-session`, `connect-mongo`, CORS |
| **Database** | MongoDB / MongoDB Atlas, Mongoose 8 |
| **Voice & Real-Time Bridge** | Twilio Voice API & Media Streams, `ws` (WebSockets), `alawmulaw` (μ-law ↔ PCM16 transcoding), linear PCM resampler |
| **AI & Speech** | Google Gemini Live API (`@google/genai`), Gemini text generation (normalization & extraction), Faster-Whisper (local Python worker via `child_process`) |
| **Integrations** | Google Calendar API (`googleapis`, `google-auth-library`), Twilio WhatsApp Messaging API |
| **Testing & Tooling** | Vitest, Supertest, `mongodb-memory-server`, Concurrently |

---

## Application Architecture

BookApt.ai is organized as three cooperating processes sharing a single MongoDB database:

1. **React Client (`client/`)** — Vite SPA on port `5173` that proxies API, OAuth, admin, and webhook requests to Express.
2. **Express Server (`server/`)** — REST API, Google OAuth2 callback handler, WhatsApp webhook, Twilio voice webhooks (`/voxlayer`), and the asynchronous post-call processing pipeline on port `5000`.
3. **Voxlayer WebSocket Bridge (`bridge-process/`)** — Dedicated real-time audio server on port `8765` bridging Twilio Media Streams ↔ Gemini Live with live tool calling and conversation logging.

```mermaid
flowchart LR
    U[User Browser] -->|HTTP :5173| C[React + Vite Client]
    C -->|/api, /calendar, /admin| S[Express API Server :5000]
    S <--> DB[(MongoDB / Atlas)]
    S <--> GC[Google Calendar API]
    S -->|REST calls.create| TW[Twilio Voice & WhatsApp]
    TW -->|POST /voxlayer/voice/outbound| S
    TW <-->|WSS /media-stream 8kHz u-law| B[Voxlayer WS Bridge :8765]
    B <-->|PCM16 + check_slot_fits| GL[Gemini Live API]
    B -->|Read Booking & Busy Blocks| DB
    TW -->|POST /voxlayer/voice/recording| S
    S --> P[Post-Call Pipeline]
    P --> W[Faster-Whisper Worker]
    W --> TB[Transcript Builder]
    TB --> N[Gemini Normalizer]
    N --> EX[Gemini Extractor]
    EX --> DB
    EX -->|Notify Outcome| TW
    EX -->|Create Event| GC
```

### Outcome Taxonomy & Negotiation State Machine

Every completed call is classified into one of seven structured outcomes:

`booked` · `pending_user_approval` · `no_availability` · `declined` · `wrong_number` · `voicemail` · `escalate_to_human`

```text
new -> in_call -> booked / no_availability / declined / wrong_number / voicemail / escalate_to_human
              \-> held_pending_approval -> (user approves via UI or WhatsApp "callback") -> in_call -> resolved
```

### Project Structure

```text
├── server/
│   ├── config/index.js          # Centralized environment configuration
│   ├── contracts/
│   │   └── bookingRequest.js    # Shared BookingRequest, CallResult, SlotWindow, NegotiationOutcome contracts
│   ├── models/                  # Mongoose schemas (BusinessRecord, Booking, NegotiationRecord, CallResultRecord, BusyBlockRecord, PipelineRetryJob, GoogleToken)
│   ├── routes/                  # Express routers (dashboard, providers, bookings, calendarAuth, whatsapp, admin)
│   ├── voxlayer/                # Calling engine & post-call pipeline
│   │   ├── bridge.js            # Twilio <-> Gemini Live WebSocket bridge + audio transcoding
│   │   ├── caller.js            # Outbound & follow-up call placement via Twilio
│   │   ├── slotMatcher.js       # Deterministic check_slot_fits tool
│   │   ├── busyStore.js         # MongoDB-backed busy-block cache
│   │   ├── negotiationState.js  # Negotiation state machine
│   │   ├── transcriber.js       # Node wrapper for local Faster-Whisper worker
│   │   ├── whisper_worker.py    # Local Faster-Whisper CLI worker (CPU/CUDA)
│   │   ├── transcriptBuilder.js # Whisper + live conversation log alignment
│   │   ├── normalizer.js        # Gemini transcript normalization & outcome classification
│   │   ├── extractor.js         # Gemini structured field & prose summary extraction
│   │   ├── geminiRetry.js       # Exponential backoff + fallback model helper
│   │   ├── pipelineRetryQueue.js# MongoDB-persisted retry queue
│   │   ├── resultStore.js       # Per-booking call history & state advancement
│   │   ├── whatsappNotifier.js  # Twilio WhatsApp result notifications
│   │   ├── mission_prompt.md    # Live agent conversation & pacing prompt
│   │   └── server.js            # /voxlayer Twilio webhook sub-router
│   ├── bookingLoader.js         # Loads & reconstructs BookingRequest from MongoDB
│   ├── calendarReader.js        # Google Calendar OAuth2 client, free/busy & event write-back
│   ├── db.js                    # MongoDB connection helper
│   ├── app.js                   # Express app factory
│   └── index.js                 # Server entrypoint
├── bridge-process/
│   └── runBridge.js             # Standalone WebSocket bridge process
├── client/
│   ├── src/
│   │   ├── api/client.js        # Fetch API wrapper
│   │   ├── components/          # StatusBadge, FlashMessages
│   │   ├── pages/               # Dashboard, Providers, NewBookingForm, CallPage, BookingResults
│   │   ├── styles/tokens.css    # Design system tokens & component styles
│   │   ├── Layout.jsx
│   │   └── App.jsx
│   └── vite.config.js           # Dev proxy to Express server
└── tests/                       # Vitest + Supertest + mongodb-memory-server test suite
```

---

## Setup & Installation Instructions

### Prerequisites

- **Node.js** `v18+` (tested on `v24`) and `npm`
- **MongoDB** (local instance or MongoDB Atlas cluster)
- **Python 3.10+** with `faster-whisper` installed (for local post-call transcription)
- **Twilio Account** (Voice number + optional WhatsApp Sandbox)
- **Google AI Studio API Key** (Gemini Live + text generation)
- **Google Cloud Console OAuth 2.0 Client** (with Google Calendar API enabled and authorized redirect URI `http://127.0.0.1:5000/calendar/callback`)
- **Tunneling tools** for live calls (`ngrok` and/or `cloudflared`)

### 1. Clone the repository

```bash
git clone https://github.com/Wahaj-udn/bookapt_friggacloud.git
cd bookapt_friggacloud
```

### 2. Install backend and frontend dependencies

```bash
npm install
npm --prefix client install
```

*(On Windows PowerShell where script execution policy blocks `npm.ps1`, use `npm.cmd`.)*

### 3. Install local Faster-Whisper

```bash
python -m pip install faster-whisper
```

Verify installation:

```bash
python -c "import faster_whisper; print('OK')"
```

### 4. Configure environment variables

Copy `.env.example` to `.env` and fill in your credentials:

```bash
cp .env.example .env
```

Key variables in `.env`:

| Variable | Description |
| --- | --- |
| `MONGODB_URI` | MongoDB local or Atlas connection string (use non-SRV `mongodb://` if local DNS blocks SRV lookups) |
| `APP_SECRET_KEY` | Secret key for Express sessions |
| `CLIENT_ORIGIN` | Frontend URL (`http://localhost:5173`) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth2 credentials |
| `GOOGLE_REDIRECT_URI` | Must match Google Cloud Console (`http://127.0.0.1:5000/calendar/callback`) |
| `GOOGLE_CALENDAR_TIMEZONE` | IANA timezone (e.g., `Asia/Kolkata`) |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` | Twilio credentials |
| `VOXLAYER_CALL_FROM_NUMBER` | Your Twilio outbound voice number (E.164) |
| `USER_WHATSAPP_NUMBER` / `TWILIO_WHATSAPP_FROM` | Optional WhatsApp recipient & Twilio sender |
| `VOXLAYER_WEBHOOK_BASE_URL` | Public HTTPS tunnel URL for port `5000` |
| `VOXLAYER_OUTBOUND_TWIML_URL` | `<tunnel-5000>/voxlayer/voice/outbound` |
| `VOXLAYER_RECORDING_STATUS_CALLBACK_URL` | `<tunnel-5000>/voxlayer/voice/recording` |
| `VOXLAYER_MEDIA_STREAM_URL` | Public `wss://` tunnel URL for port `8765` + `/media-stream` |
| `GEMINI_API_KEY` | Gemini API key for Live voice negotiation |
| `VOXLAYER_GEMINI_LIVE_MODEL` | Gemini Live model (e.g., `gemini-3.1-flash-live-preview`) |
| `VOXLAYER_NORMALIZER_MODEL` / `VOXLAYER_EXTRACTOR_MODEL` | Gemini text models for post-call pipeline |
| `VOXLAYER_PYTHON_BIN` | Python executable path with `faster-whisper` (default: `python`) |
| `VOXLAYER_WHISPER_MODEL` / `VOXLAYER_WHISPER_DEVICE` / `VOXLAYER_WHISPER_COMPUTE_TYPE` | Whisper model settings (e.g., `small`, `cpu`, `int8` or `cuda`, `float16`) |

---

## Instructions to Run the Application

### 1. Start public tunnels (required for live Twilio calls)

In two separate terminals:

```bash
# Terminal 1 — Express webhook tunnel (port 5000)
ngrok http 5000

# Terminal 2 — WebSocket media stream tunnel (port 8765)
cloudflared tunnel --url http://localhost:8765
```

Update `VOXLAYER_WEBHOOK_BASE_URL`, `VOXLAYER_OUTBOUND_TWIML_URL`, `VOXLAYER_RECORDING_STATUS_CALLBACK_URL`, and `VOXLAYER_MEDIA_STREAM_URL` (`wss://.../media-stream`) in `.env` with the generated tunnel URLs.

*(For WhatsApp `"callback"` replies, set Twilio Console → Messaging → WhatsApp Sandbox → **When a message comes in** to `https://<your-5000-tunnel>/whatsapp/incoming` as HTTP `POST`.)*

### 2. Start all three MERN processes

**Option A — Single command:**

```bash
npm run dev
```

**Option B — Separate terminals (recommended for inspecting live call logs):**

```bash
# Terminal 3 — Express API & webhooks (port 5000)
npm run server

# Terminal 4 — Voxlayer WebSocket bridge & live call transcript logs (port 8765)
npm run bridge

# Terminal 5 — React frontend (port 5173)
npm run client
```

### 3. Verify health & open the app

- Express health: `http://127.0.0.1:5000/health` → `{"ok":true,"service":"bookapt-mern"}`
- Webhook health: `https://<your-5000-tunnel>/voxlayer/health` → `{"ok":true,"service":"voxlayer-voice-webhook"}`
- Web UI: `http://localhost:5173`

### 4. Run automated tests & production build

```bash
npm test
npm --prefix client run build
```

All tests run against an isolated `mongodb-memory-server` instance and cover `slotMatcher`, `negotiationState`, `bookingLoader`, and the `/api/providers` + `/api/bookings` routes.

---

## Screenshots & Demonstration

<img width="1918" height="1198" alt="image" src="https://github.com/user-attachments/assets/0e7a70eb-e8c4-4577-84b5-d8faabac0f13" />

- **Dashboard:** `![Dashboard](docs/screenshots/dashboard.png)` — Saved providers, recent bookings, and Google Calendar connection status.
<img width="1920" height="1200" alt="image" src="https://github.com/user-attachments/assets/c625f6a1-70e4-409d-90a9-7543c14a9f01" />

- **New Booking Form:** `![New Booking](docs/screenshots/new-booking.png)` — Preferred/fallback time selection, duration, instructions, and calendar window.

  <img width="1920" height="1200" alt="image" src="https://github.com/user-attachments/assets/55fa978e-7bee-40f1-8e3e-a3c07398cf58" />

- **Live AI Call Monitor:** `![Live Call](docs/screenshots/live-call.png)` — Real-time animated waveform and automatic status polling.

  <img width="1920" height="1200" alt="image" src="https://github.com/user-attachments/assets/f3f061b5-36b0-4c31-af14-fe8ecfb861bd" />

- **Booking Results & Transcript:** `![Results](docs/screenshots/results.png)` — Outcome badge, confirmed slot / hold-approval controls, prose summary, and collapsible call transcript.

  <img width="1627" height="967" alt="image" src="https://github.com/user-attachments/assets/5245d2a5-683b-4f2b-9345-b7490b3a9e6c" />

- **Google Calendar integration:**  — Updated google calendar according to the appointment timings

---

## AI Development Experience — Using Code0 (CodeZero)

During the development of BookApt.ai, I used **Code0 (CodeZero)** — the local-first, AI-native VS Code extension and engineering workspace built by **Frigga Cloud Labs** — as my primary planning and architectural decision-making assistant.

CodeZero's **"context first, then code"** workflow (`Understand → Plan → Build`), unified repository indexing, and plan-gated execution helped me design the system cleanly before writing implementation code. Because CodeZero operates locally inside VS Code and works alongside AI coding agents without sending source files off-device, I could map module boundaries, evaluate trade-offs between architectural options, and approve a dependency-safe build sequence before committing to any major subsystem.

### Specific Tasks Where I Used Code0

1. **System Architecture & Service Boundary Planning:**
   Used Code0 to decide the three-process MERN topology (`client/`, `server/`, and standalone `bridge-process/`) and define the shared `BookingRequest` / `CallResult` / `NegotiationOutcome` data contract so the Express API, WebSocket bridge, and post-call pipeline stay decoupled around one clean seam (`bookingLoader.js`).

2. **MongoDB Schema & State-Machine Design:**
   Used Code0 to plan separate Mongoose collections for `BusinessRecord`, `Booking`, `NegotiationRecord`, `CallResultRecord`, `BusyBlockRecord`, and `PipelineRetryJob`, keeping the negotiation state machine independent from booking CRUD and enforcing unique `bookingId` indexes, automatic `timestamps`, and a no-timeout guarantee on `held_pending_approval`.

3. **Real-Time Audio Pipeline & Bridge Trade-Off Decisions:**
   Used Code0 to evaluate the Node.js audio transcoding strategy for bridging Twilio Media Streams (8 kHz μ-law) and Gemini Live (16 kHz / 24 kHz PCM16), leading to the decision to use pure-JS `alawmulaw` plus a linear resampler instead of spawning `ffmpeg` per frame, and to design the debounced RMS barge-in detector to prevent call stuttering.

4. **Local Transcription & Post-Call Pipeline Design:**
   Used Code0 to decide between hosted transcription APIs and local **Faster-Whisper** execution, choosing a self-contained Python worker (`server/voxlayer/whisper_worker.py`) invoked from Node with automatic memory-error fallback (`small` → `base` → `tiny`), followed by the two-pass Gemini `normalizer` → `extractor` pipeline and MongoDB retry queue.

5. **Google OAuth2 (PKCE) & Build-Sequence Verification:**
   Used Code0 to plan the Google Calendar OAuth2 PKCE + CSRF `state` flow using `express-session` with `connect-mongo` and Vite proxying (including aligning session cookie host with `GOOGLE_REDIRECT_URI` to prevent state mismatches), and to structure the dependency-safe build order and automated `vitest` + `mongodb-memory-server` test plan.

### Key Architectural Decisions Planned with Code0

| Area | Decision Planned in Code0 | Impact |
| --- | --- | --- |
| **Process Isolation** | Separate `bridge-process/` from the Express API | Keeps real-time WebSocket audio streaming isolated from HTTP webhooks and post-call processing |
| **Data Separation** | Independent `negotiation_records` and `call_results` collections | Clean state-machine transitions with unique `bookingId` indexes and no timeout on held offers |
| **Audio Transcoding** | Pure-JS `alawmulaw` + linear PCM resampler | Avoids per-frame `ffmpeg` spawn latency for real-time Twilio ↔ Gemini Live audio |
| **Transcription** | Self-contained local `whisper_worker.py` with `small → base → tiny` fallback | Zero extra hosted API keys required and resilient under tight host memory |
| **OAuth & Sessions** | `connect-mongo` sessions + redirect-host alignment | Survives server restarts and prevents `localhost` vs `127.0.0.1` CSRF state mismatches |

### Reflections on Using Code0

- **Plan-gated execution prevented rework:** Approving module boundaries, contracts, and the dependency-safe build order *before* coding kept the Express API, WebSocket bridge, and React UI aligned on the first pass.
- **Cross-module context mattered:** Having Code0 reason across `server/`, `bridge-process/`, and `client/` made it easier to trace end-to-end flows (like `check_slot_fits` tool calling and post-call status polling) without drifting contracts.
- **Local-first workflow:** Because indexing and planning stay local inside VS Code, I could iterate freely on a project involving Twilio, Google OAuth, and Gemini configuration without exposing source files externally.

---

## License

Built for the **Frigga Cloud Software Developer Intern** assessment.

