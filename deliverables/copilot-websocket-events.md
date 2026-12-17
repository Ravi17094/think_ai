# J-03: copilot WebSocket event schema

Owner: Jnanadeep · Code: `backend/sockets/copilotSocket.js`, `backend/services/copilot/sessionStore.js` · Tests: `backend/test/copilot/copilotSocket.test.js`

Socket.IO namespace **`/copilot`** on the backend port, with the same JWT, RBAC and rate limits as `POST /api/copilot/chat`.

## Connect

```js
import { io } from "socket.io-client";
const socket = io(`${API_URL}/copilot`, { auth: { token: accessToken } });
socket.on("connect_error", (err) => console.log(err.data)); // { status, code, message }
```

| Situation | `connect_error` `err.data` |
|---|---|
| No token, invalid or expired token, or unknown user | `{ status: 401, code: "AUTH_REQUIRED", message }` |
| Role lacks `copilot:access` | `{ status: 403, code: "PERMISSION_DENIED", message }` |

The role is read from the database at connect time and checked again on every `copilot:ask`, so a revoked permission takes effect immediately.

## Client to server

### `copilot:ask` (payload, ack?)

| Field | Type | Required | Notes |
|---|---|---|---|
| `question` | string, 1 to 2000 chars | yes | |
| `contextType` | `lesson` \| `code` \| `forum` \| `dashboard` \| `instructor` \| `general` | yes | |
| `lessonId` | positive integer | no | learners must be enrolled |
| `sessionId` | `[A-Za-z0-9_-]{1,64}` | no | generated when missing |

Ack: `{ ok: true, sessionId }`, or `{ ok: false, code, message }` where `code` is `VALIDATION_ERROR`, `PERMISSION_DENIED`, `RATE_LIMITED` or `SESSION_BUSY`.

### `copilot:resume` (payload, ack?)

Send this after a reconnect: `{ sessionId, lastSeq }`. The server replays the buffered tokens with `seq > lastSeq`, then the client keeps receiving the live stream. Only the session's owner can resume it.

Ack: `{ ok: true, sessionId, replayed, dropped, complete }`. `dropped` counts tokens that fell outside the 50-token buffer. The error code is `SESSION_NOT_FOUND` (expired, wrong user or unknown session).

## Server to client

### `copilot:stream`

| Field | Type | Meaning |
|---|---|---|
| `sessionId` | string | session the token belongs to |
| `token` | string | text chunk (`""` on the final event) |
| `isComplete` | boolean | `true` only on the single final event |
| `latencyMs` | number | ms since the question was received (never decreases) |
| `seq` | integer | 1-based position, for resume and ordering (`null` if the session was evicted mid-stream) |
| `replayed` | `true` | present only on tokens re-sent by `copilot:resume` |

The final event also carries `tokenCount`, `latencyMs` (total) and `firstTokenLatencyMs`.

```json
{ "sessionId": "player-42", "token": " closure", "isComplete": false, "latencyMs": 412, "seq": 7 }
{ "sessionId": "player-42", "token": "", "isComplete": true, "latencyMs": 1830, "seq": 43, "tokenCount": 42, "firstTokenLatencyMs": 310 }
```

### `copilot:error`

`{ sessionId, code, message }`. Codes are the ack codes above plus the provider codes: `COPILOT_NOT_CONFIGURED`, `COPILOT_PROVIDER_BUSY`, `COPILOT_PROVIDER_ERROR`, `COPILOT_TIMEOUT` and `COPILOT_INTERNAL_ERROR`. Provider details and keys are never sent.

## Buffer and limits

| Setting | Default | Env |
|---|---|---|
| Replay buffer per session | last 50 tokens | `COPILOT_REPLAY_BUFFER` |
| Session lifetime | 10 min after the last token | `COPILOT_SESSION_TTL_MS` |
| Chat rate limit, free tier | 20 per minute per user (shared with HTTP) | `COPILOT_CHAT_LIMIT` |
| Chat rate limit, premium tier | 100 per minute per user | `COPILOT_CHAT_PREMIUM_LIMIT` |

When a client disconnects it leaves the session room. The answer keeps generating and buffering, so a later `copilot:resume` can pick it up.

## Verified by tests (J-06)

The socket suite has 21 cases. It covers:

- connecting with no token (401) and without permission (403);
- the payload schema and the single `isComplete` event;
- replay without duplicates or gaps;
- the 50-token buffer limit and the `dropped` count;
- delivering 100 tokens in under 1 s;
- session isolation;
- disconnect cleanup;
- 20 clients asking concurrently, and 20 subscribers on one live session;
- shared and premium rate limits;
- provider errors.
