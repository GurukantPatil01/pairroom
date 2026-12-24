# Pairroom

One-to-one video rooms with an invite URL, device preview, text chat and reconnect support. This is a local project. The walkthrough uses simulated media. No public service or GitHub remote is configured.

## Run locally

With Docker Desktop running, open a terminal in the extracted pairroom folder and run

```sh
docker compose up --build
```

Open http://localhost:3000. Stop with `docker compose down`. MongoDB uses a persistent volume and has no published port. The Compose file is for local development only.

Alternatively install Node 24 and start MongoDB 7 on 127.0.0.1 port 27017. From the project folder run

```sh
npm ci
npm run build
npm start
```

For custom configuration copy .env.example to .env and use `node --env-file=.env server.js` in place of npm start. Rebuild after frontend edits. The Node process serves the compiled app. The project uses React with Vite, Express, Socket.IO, the MongoDB driver and native WebRTC.

## First call

1. Create a room, enter your name and check the preview. Enable devices independently. Use headphones if both browsers are nearby.
2. Join and copy the invite. Paste into an incognito window or a different browser profile on this computer. Duplicating the host tab can copy its session credentials and replace the first socket.
3. Join as the guest. Test camera, mic and chat. Refresh the guest and rejoin in that tab to restore the conversation. A third browser should get a room-full message.
4. Leave only disconnects your seat. Use Try again to return in the same tab. End for all permanently closes the link. Only the host can do that.
5. A localhost invitation only works on this computer. Before a remote interview deploy over HTTPS, set up TURN and test a real two-network call. Create a new room shortly before the interview.

## Design and API

- server.js owns admission, persistence, signaling and temporary TURN credentials. main.jsx implements the lobby, call, chat and device controls. rtc.js owns the peer lifecycle. Room state lives in one server process. Use one replica.
- POST /api/rooms returns id and host token. GET /api/rooms/:id returns expiry for open rooms. GET /health checks Mongo. GET /api/rooms/:id/participants and GET /api/rooms/:id/messages require a participant bearer token. Participants returns the two seat records with last join times, not live presence. Messages returns up to 100 recent entries in chronological order.
- Socket.IO authentication includes id, name and token. One Mongo conditional update claims the guest seat. Host and guest tokens are random secrets stored in sessionStorage. Mongo keeps hashes. The first person with the link can take the guest seat. There is no account or identity check. Closing a tab can strand its seat. Create a new room if credentials are lost.
- Each pair event establishes a unique negotiation ID. Only the host offers. The guest answers and early network candidates wait until the remote description is set. On disruption Socket.IO retries signaling, and a fresh pairing replaces stale media connections. Retry is available for a stalled connection. The media path can use a TURN relay. Express never stores audio or video.
- Chat writes are acknowledged after insertion. A message nonce scopes retries to a sender and a room. If a send is unconfirmed, retry the unchanged draft. History is stored as plain text in MongoDB and visible to the service operator. The app checks expiry after 24 hours. Mongo TTL deletes records asynchronously, so physical deletion may occur later. Ending a meeting revokes access immediately.
- The app has HTTP rate limits and a per-socket event budget. Before opening it broadly, also rate-limit handshakes at the proxy, protect logs and add abuse controls. Keep secrets out of source control.

## Verification

Start the app first. Node integration tests create a disposable room, race two guests, check API authorization, retry a chat write, reconnect and invalidate the link.

```sh
npm test
```

For the browser smoke test, use Python with Playwright and Chromium. Set CHROMIUM to a local Chromium executable if needed. Use only against a trusted local instance.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install playwright
python -m playwright install chromium
python smoke.py
```

The smoke test uses synthetic devices and checks inbound audio and video bytes, toggles, chat, a third participant, recovery and closure. Set RELAY_ONLY=1 when a TURN service is configured to require relay candidates. BASE_URL overrides the default test URL. Separately test Safari, mobile browsers, permission denial, hardware contention and Wi-Fi changes before relying on it for an interview.

## Later deployment

Use a long-running Node service with WebSocket support. Use the Dockerfile or build with npm ci and npm run build, then run npm start. Set MONGODB_URI with an explicit database name and a scoped user, PUBLIC_ORIGIN to the exact HTTPS origin without a trailing slash, and PORT as assigned by the host. Set TRUST_PROXY=1 only behind one trusted proxy that overwrites forwarded headers. Check /health. Use secure provider secret storage.

Set TURN_URLS to comma-separated turn and turns endpoints (UDP, TCP and TLS as available) and TURN_SECRET to the matching coturn shared secret. The server generates expiring credentials for admitted browsers. If omitted, only STUN is used and some networks will fail. STUN_URL overrides the default Google STUN endpoint. Choose a relay near participants and restrict relay access to internal addresses. Test forced relay before going live.

## Interview talking points

- Scaling signaling requires shared presence, a room owner or coordinated negotiation IDs, and a Socket.IO adapter. Use sticky routing if using polling. Direct media keeps the single server lightweight for two-person rooms.
- For transcription obtain consent from both people, route separate audio tracks to a media service, attach timestamps and speaker labels, and queue summary generation with a review step.
- For recordings require explicit opt-in, show a persistent recording indicator, encrypt objects, expire signed links, enforce retention policies and verify deletion of derivatives and backups.
- For contact sharing disclose the policy, flag potential phone numbers and email addresses before sending, allow corrections and minimize logging. Voice monitoring needs a separate consent decision and review for false positives.

walkthrough.txt contains the narration script. The video uses synthetic narration, screen captures and a short moving camera test. Review and record in your own voice for a personal submission if preferred.
