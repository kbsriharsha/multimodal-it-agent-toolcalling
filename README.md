# Multimodal IT Agent · Direct tool calling

A voice-first, multimodal IT support agent using Gemini Live and a simulated ServiceNow backend. The existing watch-triage dashboard shows the conversation, accepted camera evidence, actual tool calls and a nine-milestone resolution journey. Gemini Live chooses individual tools based on the employee's speech and camera context. Each tool validates its own business prerequisites and returns actual results.

For the deterministic workflow-based implementation, see [multimodal-it-agent](https://github.com/kbsriharsha/multimodal-it-agent).

## Quick start

Requirements: Node.js 22+, npm, and a browser with camera and microphone access.

```bash
npm ci
npm run dev
```

Open [http://localhost:5174](http://localhost:5174). The backend listens on `127.0.0.1:3003`. These ports are separate from the original application. The default scripted provider invokes the same backend tools without an API key. Use the sample employee ID **EMP1001**, COROS PACE 4 watch, and sample serial `CP4-84X2917` from `server/servicenow-demo.json`.

For real voice and camera understanding, create `.env.local` from `.env.example`, set `GEMINI_API_KEY` and `VITE_REALTIME_PROVIDER=gemini`, and restart the development servers. The default model is `gemini-3.8-live`. The server issues ephemeral tokens, so keep the permanent API key in `.env.local`. If Gemini reports a spending cap, review the limit in [Google AI Studio](https://aistudio.google.com/spend). A scripted run remains available using `VITE_REALTIME_PROVIDER=mock npm run dev`.

## Demo

Start the session and tell the agent that the corporate watch will not turn on. Once the agent understands the issue, show the front of the watch when asked, then the back, and confirm or correct the proposed device. When asked, provide your employee ID. Follow the approved knowledge steps and report whether recovery worked. If the device turns on, show the powered-on screen. In scripted mode use the manual photo buttons. A continued failure can be escalated instead.

The data is fictional. For a physical watch, align the sample asset's exact model and readable serial in the fixture with the test device. A mismatching serial blocks the CI lookup. Use approved manufacturer guidance and enterprise knowledge for actual troubleshooting.

## Architecture

```mermaid
flowchart LR
    Employee <--> UI[React dashboard]
    UI <-->|Audio, video, text and tool responses| Live[Gemini Live]
    Live -->|Chosen individual tool| UI
    UI -->|One request per tool| Tools[Node tool registry]
    Tools --> SN[ServiceNow demo adapter]
    Tools --> Session[Session facts and action trace]
    Session -->|Authoritative snapshots| UI
```

Gemini Live handles conversation and decides when to use each tool. The frontend sends finalized transcripts only to the conversation display. Camera frames stream to the Live session at up to one per second. For an evidence tool call the browser freezes the latest JPEG actually sent to Gemini at the time it receives the call; stale or unavailable frames are rejected. This avoids forced inspection prompts and per-frame HTTP requests. The Live model reports its observation; the demo trusts the browser relay and cannot independently prove which exact frame the model reasoned over. The displayed evidence is the saved transmitted frame.

The backend stores session facts and validates dependencies without a prescribed stage sequence. The tool registry and model declarations share a JSON contract. The short tool calls that advance the conversation use blocking execution, allowing Gemini to resume when their results arrive. Recording guidance already communicated uses a non-blocking call. Independent choices remain available to the agent, while each tool checks its own prerequisites. Tool traces include observed running and completed/failed operations and backend execution durations. The nine progress indicators derive from actual session facts, including the recorded issue and communicated guidance. Successful guidance records use silent tool responses. The client does not inject repeated conversational prompts when the camera changes state or a response takes longer than expected.

| Tool | Operation |
| --- | --- |
| `record_issue` | Record the employee-reported issue |
| `identify_device` | Record a candidate or correction from vision or employee speech |
| `capture_evidence` | Save a fresh transmitted front, back or powered-on photo |
| `confirm_device` | Record the employee's confirmation with both photos available |
| `verify_employee` | Verify the employee-provided ID |
| `lookup_ci` | Match the confirmed device and verified employee to the CI |
| `verify_asset_assignment` | Validate the CI's employee assignment |
| `search_knowledge` | Retrieve approved power recovery guidance for the matched CI |
| `create_incident` | Create an incident after verification and assignment |
| `record_guidance` | Record approved knowledge steps already communicated to the employee |
| `report_recovery` | Record the employee's recovery report |
| `resolve_incident` | Resolve after reported success and fresh powered-on evidence |
| `escalate_incident` | Escalate the open incident with the employee's reason |

Repeated calls with the same call ID return the prior result, and incident creation cannot produce a duplicate for the session. Out-of-order calls receive their missing prerequisites. Corrections before incident creation invalidate dependent records. A changed device or employee after incident creation requires a new session or escalation.

## Backend API

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/gemini/token` | POST | Issue a short-lived Live token |
| `/api/support/sessions` | POST | Create an isolated session (`mode`: `mock` or `live`) |
| `/api/support/sessions/:id` | GET | Read authoritative session state |
| `/api/support/sessions/:id/tools` | POST | Execute an individual tool (`callId`, `name`, `args`, optional capture `frame`) |
| `/api/support/sessions/:id` | DELETE | End a session and release retained evidence |

A frame payload is supplied only for `capture_evidence`, with the transmitted frame ID, capture time and JPEG base64 content. The server caps frame size and age, validates the requested view and reported physical-watch evidence, and rejects reusing a frame as another view. All other tools require only their declared structured arguments.

## Tests

```bash
npm run test:tools
npm run build
VITE_REALTIME_PROVIDER=gemini npm run build
```

For browser integration tests install Chromium if needed (`npx playwright install chromium`). With a scripted server running, use `npm run test:smoke`. With `VITE_REALTIME_PROVIDER=gemini npm run dev`, use `npm run test:gemini-setup` and `npm run test:gemini-contract`. These tests stub the Gemini connection and use the actual backend, verifying each independently selected tool, frame provenance, recovery from failed prerequisites, progress milestones, media cleanup, and startup errors without paid Gemini calls. Real camera recognition and conversational performance require a physical watch and an actual Live session.

## Project structure

- `server/session-tools.mjs` owns the tool implementations and session facts.
- `shared/tools.json` declares the individual tools and their schemas.
- `server/servicenow.mjs` is the local ServiceNow fixture adapter.
- `src/services/realtimeAI/` contains the Gemini Live and scripted model adapters and browser audio handling.
- `src/state/` dispatches tool calls and binds authoritative results to the reused dashboard.

The demo uses local JSON records and loopback-only HTTP access. Employee ID verification is a fixture check; production requires authenticated identity, scoped ServiceNow API operations, durable audit records, trustworthy evidence validation, and reviewed data retention. Live microphone and camera frames are sent to Google Gemini while enabled. Accepted photos and session records remain in memory until the session ends or expires. Production deployment requires authorization and monitoring.

The voice-first interaction pattern was inspired by the [Insurance Claim Live Agent Team](https://github.com/Shubhamsaboo/awesome-llm-apps/tree/main/voice_ai_agents/insurance_claim_live_agent_team).

## License

Licensed under the [MIT License](LICENSE).
