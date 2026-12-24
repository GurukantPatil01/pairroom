import express from "express";
import { createServer } from "node:http";
import { createHash, randomBytes, randomUUID, createHmac } from "node:crypto";
import { MongoClient } from "mongodb";
import { Server } from "socket.io";
import { rateLimit } from "express-rate-limit";

const env = process.env;
const db = (
  await new MongoClient(
    env.MONGODB_URI || "mongodb://127.0.0.1:27017/pairroom",
    { serverSelectionTimeoutMS: 5000 },
  ).connect()
).db();
const meetings = db.collection("meetings");
const participants = db.collection("participants");
const messages = db.collection("messages");
for (const collection of [meetings, participants, messages])
  await collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
await messages.createIndex({ room: 1, createdAt: -1 });

const app = express();
const http = createServer(app);
const io = new Server(http, {
  maxHttpBufferSize: 64000,
  pingTimeout: 12000,
  allowRequest: (req, done) =>
    done(
      null,
      !env.PUBLIC_ORIGIN ||
        !req.headers.origin ||
        req.headers.origin === env.PUBLIC_ORIGIN,
    ),
});
if (env.TRUST_PROXY === "1") app.set("trust proxy", 1);
app.use((req, res, next) => {
  res.set("Referrer-Policy", "no-referrer").set("X-Frame-Options", "DENY");
  next();
});
app.use(
  "/api",
  rateLimit({ windowMs: 60000, limit: 100 }),
  (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  },
);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const valid = (value) =>
  typeof value === "string" && /^[\w-]{20,80}$/.test(value);
const active = (id) => ({
  _id: id,
  endedAt: null,
  expiresAt: { $gt: new Date() },
});
app.get("/health", async (req, res) => {
  await db.command({ ping: 1 });
  res.send("ok");
});
app.post(
  "/api/rooms",
  rateLimit({ windowMs: 60000, limit: 15 }),
  async (req, res) => {
    const id = randomBytes(18).toString("base64url"),
      token = randomBytes(32).toString("base64url");
    await meetings.insertOne({
      _id: id,
      host: digest(token),
      guest: null,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 86400000),
    });
    res.status(201).json({ id, token });
  },
);
app.get("/api/rooms/:id", async (req, res) => {
  const room = await meetings.findOne(active(req.params.id));
  if (!room) return res.sendStatus(404);
  res.json({ expiresAt: room.expiresAt });
});
const history = (room) =>
  messages
    .find({ room })
    .sort({ createdAt: -1, _id: -1 })
    .limit(100)
    .toArray()
    .then((rows) => rows.reverse());
app.get("/api/rooms/:id/:kind", async (req, res) => {
  const { id, kind } = req.params;
  const key = digest((req.get("Authorization") || "").replace(/^Bearer /, ""));
  const meeting = await meetings.findOne(active(id));
  if (!meeting || ![meeting.host, meeting.guest].includes(key))
    return res.sendStatus(403);
  if (kind === "messages") return res.json(await history(id));
  if (kind === "participants")
    return res.json(
      await participants
        .find({ room: id }, { projection: { _id: 0 } })
        .toArray(),
    );
  res.sendStatus(404);
});
app.post("/api/rooms/:id/summarize", express.json({ limit: "32kb" }), async (req, res) => {
  if (!env.GEMINI_API_KEY) return res.json({ mode: "local" });
  const key = digest((req.get("Authorization") || "").replace(/^Bearer /, ""));
  const meeting = await meetings.findOne(active(req.params.id));
  if (!meeting || ![meeting.host, meeting.guest].includes(key))
    return res.sendStatus(403);
  const transcript =
    typeof req.body?.transcript === "string"
      ? req.body.transcript.slice(0, 12000)
      : "";
  if (!transcript.trim()) return res.status(400).json({ error: "Empty transcript" });
  try {
    const r = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=" +
        encodeURIComponent(env.GEMINI_API_KEY),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text:
                    "Summarize this video call concisely as markdown with sections: Summary (2-3 bullets), Action Items (checklist), Open Questions, and Topics. Do not invent facts.\n\n" +
                    transcript,
                },
              ],
            },
          ],
        }),
      },
    );
    if (!r.ok) return res.json({ mode: "local" });
    const data = await r.json();
    const markdown =
      data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
    res.json(markdown ? { mode: "gemini", markdown } : { mode: "local" });
  } catch {
    res.json({ mode: "local" });
  }
});
app.use("/api", (req, res) => res.sendStatus(404));
app.use(express.static("dist"));
app.get("/r/:id", (req, res) =>
  res.sendFile("dist/index.html", { root: process.cwd() }),
);
app.use((err, req, res, next) =>
  res.status(503).json({ error: "Service temporarily unavailable" }),
);

function iceServers() {
  const servers = [{ urls: env.STUN_URL || "stun:stun.l.google.com:19302" }];
  if (env.TURN_SECRET && env.TURN_URLS) {
    const username = Math.floor(Date.now() / 1000 + 86400) + ":" + randomUUID();
    servers.push({
      urls: env.TURN_URLS.split(","),
      username,
      credential: createHmac("sha1", env.TURN_SECRET)
        .update(username)
        .digest("base64"),
    });
  }
  return servers;
}
// Each seat is bound to a secret for the room lifetime, including after a disconnect.
const live = new Map();
function refresh(state) {
  state.epoch = randomUUID();
  const { host, guest, epoch } = state;
  for (const s of [host, guest])
    if (s) {
      const other = s === host ? guest : host;
      s.emit("pair", {
        epoch,
        peer: other?.data.profile || null,
        offer: s === host,
      });
    }
}
function closeRoom(id, state) {
  if (!state) return;
  clearTimeout(state.timer);
  live.delete(id);
  for (const s of [state.host, state.guest])
    if (s) {
      s.emit("ended");
      s.disconnect(true);
    }
}
io.use(async (socket, next) => {
  const { id, token, name } = socket.handshake.auth || {};
  if (
    !valid(id) ||
    !valid(token) ||
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 40
  )
    return next(new Error("Check your name and invitation."));
  try {
    const key = digest(token);
    // Conditional update makes concurrent claims for the last seat mutually exclusive.
    const meeting =
      (await meetings.findOneAndUpdate(
        { ...active(id), host: { $ne: key }, guest: null },
        { $set: { guest: key } },
        { returnDocument: "after" },
      )) || (await meetings.findOne(active(id)));
    if (!meeting) return next(new Error("This room has ended or expired."));
    const role =
      meeting.host === key ? "host" : meeting.guest === key ? "guest" : null;
    if (!role) return next(new Error("Room full. Both seats are reserved."));
    const profile = { role, name: name.trim(), mic: false, cam: false };
    await participants.updateOne(
      { _id: id + role },
      {
        $set: {
          room: id,
          role,
          name: profile.name,
          lastJoinedAt: new Date(),
          expiresAt: meeting.expiresAt,
        },
      },
      { upsert: true },
    );
    socket.data = { id, profile, expires: meeting.expiresAt };
    next();
  } catch {
    next(new Error("Database unavailable. Try again."));
  }
});
io.on("connection", (s) => {
  const { id, profile, expires } = s.data;
  const role = profile.role;
  let state = live.get(id);
  if (!state) {
    state = {
      timer: setTimeout(
        () => closeRoom(id, state),
        Math.max(1, expires - Date.now()),
      ),
    };
    live.set(id, state);
  }
  const old = state[role];
  state[role] = s;
  if (old) {
    old.emit("replaced");
    old.disconnect(true);
  }
  const other = () => state[role === "host" ? "guest" : "host"];
  s.on("disconnect", () => {
    if (state[role] !== s) return;
    delete state[role];
    if (!other()) {
      clearTimeout(state.timer);
      live.delete(id);
    } else refresh(state);
  });
  let count = 0,
    windowStart = Date.now();
  s.use((packet, next) => {
    if (Date.now() - windowStart > 10000) {
      count = 0;
      windowStart = Date.now();
    }
    if (++count > 200) return s.disconnect(true);
    if (state[role] === s && expires > Date.now()) next();
  });
  s.on("signal", (data) => {
    if (data?.epoch === state.epoch) other()?.emit("signal", data);
  });
  s.on("media", (data) => {
    profile.cam = data?.cam === true;
    profile.mic = data?.mic === true;
    other()?.emit("media", profile);
  });
  s.on("caption", (data) => {
    const text = typeof data?.text === "string" ? data.text.trim().slice(0, 300) : "";
    if (!text) return;
    other()?.emit("caption", {
      speaker: profile.name,
      text,
      final: data?.final === true,
      at: new Date().toISOString(),
    });
  });
  let lastReset = 0;
  s.on("retry", () => {
    if (Date.now() - lastReset > 2000) {
      lastReset = Date.now();
      refresh(state);
    }
  });
  s.on("chat", async (data, ack) => {
    if (typeof ack !== "function") return;
    const body = typeof data?.body === "string" ? data.body.trim() : "";
    if (!body || body.length > 1500 || !valid(data?.nonce)) return ack(false);
    const msg = {
      _id: id + role + data.nonce,
      room: id,
      role,
      name: profile.name,
      body,
      createdAt: new Date(),
      expiresAt: expires,
    };
    try {
      await messages.insertOne(msg);
      other()?.emit("chat", msg);
      ack(msg);
    } catch (e) {
      ack(
        e.code === 11000
          ? await messages.findOne({ _id: msg._id }).catch(() => false)
          : false,
      );
    }
  });
  s.on("end", async (ack) => {
    if (role !== "host" || typeof ack !== "function") return;
    try {
      await meetings.updateOne({ _id: id }, { $set: { endedAt: new Date() } });
      ack(true);
      closeRoom(id, live.get(id));
    } catch {
      ack(false);
    }
  });
  s.emit("ready", {
    role,
    iceServers: iceServers(),
    aiEnabled: Boolean(env.GEMINI_API_KEY),
  });
  refresh(state);
  meetings
    .findOne(active(id))
    .then((row) => {
      if (!row) closeRoom(id, live.get(id));
    })
    .catch(() => s.disconnect(true));
});
http.listen(env.PORT || 3000, () =>
  console.log("Pairroom listening on", env.PORT || 3000),
);
