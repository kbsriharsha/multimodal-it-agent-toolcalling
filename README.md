# Multimodal IT Agent — Tool Calling

A voice-first IT support agent that helps an employee troubleshoot a corporate fitness watch. Gemini Live listens to the employee, interprets the camera feed, and chooses tools for device identification, employee verification, incident management, and troubleshooting.

The dashboard shows the conversation, captured photos, live tool calls, and resolution progress.

![Completed multimodal support session showing captured watch evidence, ServiceNow tool calls, and nine completed resolution milestones](docs/demo.png)

## Architecture

```mermaid
flowchart LR
    Employee <-->|Voice and video| UI[React dashboard]
    UI <-->|Live session| Gemini[Gemini Live]
    UI <-->|Tool calls and results| API[Node.js API]
    API --> SN[ServiceNow demo]
```

Gemini decides which tool to call next. The Node.js backend checks prerequisites, validates arguments, and prevents duplicate incidents. The full tool contract is in [`shared/tools.json`](shared/tools.json), and the system prompt is in [`GeminiLiveService.ts`](src/services/realtimeAI/GeminiLiveService.ts).

## Run locally

Requires Node.js 22+ and a browser with camera and microphone access.

```bash
npm ci
npm run dev
```

Open [localhost:5174](http://localhost:5174). The default scripted mode works without an API key.

For a live session, copy `.env.example` to `.env.local`, set `GEMINI_API_KEY` and `VITE_REALTIME_PROVIDER=gemini`, then restart. The default model is `gemini-3.8-live`.

Get an API key from [Google AI Studio](https://aistudio.google.com/).

## Try the demo

Start a support session and describe a watch that won't turn on. Show both sides of the watch, confirm its model, verify your employee ID, and follow the troubleshooting guidance. If it powers on, show the display so the agent can resolve the incident.

The demo uses a fictional ServiceNow dataset in [`server/servicenow-demo.json`](server/servicenow-demo.json). Use `EMP1001` in scripted mode, or adjust the fixture to match the physical watch you're testing. Live audio and video are sent to Gemini. Evidence and session records are held in memory.

## Tests

```bash
npm run test:tools
npm run build
```

With the app running, use `npm run test:smoke` for scripted mode or `npm run test:gemini-contract` and `npm run test:gemini-setup` for live mode. Browser tests require Chromium (`npx playwright install chromium`) and use simulated Gemini responses.

## License

[MIT](LICENSE)

The voice-first interaction pattern was inspired by the [Insurance Claim Live Agent Team](https://github.com/Shubhamsaboo/awesome-llm-apps/tree/main/voice_ai_agents/insurance_claim_live_agent_team).
