import "@fontsource-variable/inter/index.css";
import React, { useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  Plus,
  ArrowRight,
  Link2,
  Copy,
  Check,
  PhoneOff,
  MessageSquare,
  Send,
  X,
  Users,
  Clock3,
  ShieldCheck,
  RefreshCw,
  Volume2,
  Sparkles,
  Wand2,
  Subtitles,
  Sun,
  ShieldAlert,
  FileText,
  Lightbulb,
} from "lucide-react";
import { connectPeer } from "./rtc";
import { FILTERS, getFilter, createVideoProcessor } from "./effects";
import {
  analyzeConversation,
  suggestReplies,
  detectSensitiveInfo,
  formatMeetingNotes,
  supportsSpeechRecognition,
  startCaptions,
} from "./ai";
import "./style.css";

const room = location.pathname.split("/")[2];
const url = location.origin + "/r/" + room;
const request = (path, options) =>
  fetch("/api/rooms" + path, {
    signal: AbortSignal.timeout(10000),
    ...options,
  });

function Brand() {
  return (
    <div className="brand">
      <i>
        <Video size={22} fill="white" />
      </i>
      Pairroom
    </div>
  );
}

function Header() {
  return (
    <header>
      <Brand />
      <span>
        <span className="dot" /> One-to-one video
      </span>
    </header>
  );
}

function Home() {
  const [link, setLink] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      const res = await request("", { method: "POST" });
      if (!res.ok) throw Error();
      const { id, token } = await res.json();
      sessionStorage.setItem(id, token);
      location.assign("/r/" + id);
    } catch {
      setBusy(false);
      setError(
        "Could not create a room. Check your connection and browser storage, then retry.",
      );
    }
  }

  function join(e) {
    e.preventDefault();
    try {
      const u = new URL(link.trim(), location.origin);
      if (u.origin !== location.origin || !/^\/r\/[\w-]{24}$/.test(u.pathname))
        throw Error();
      location.assign(u.pathname);
    } catch {
      setError("Paste a complete Pairroom invite link.");
    }
  }

  return (
    <>
      <Header />
      <main className="home">
        <section>
          <small>VIDEO CALLS FOR TWO</small>
          <h1>
            Just you <br />
            and <em>one more.</em>
          </h1>
          <p>
            Start a private video call in seconds with real-time filters, live
            captions, and smart meeting notes right in your browser.
          </p>
          <button className="primary" disabled={busy} onClick={create}>
            <Plus />
            {busy ? "Creating…" : "Create a room"}
          </button>
          <form onSubmit={join}>
            <Link2 />
            <input
              aria-label="Invite link"
              placeholder="Paste an invite link"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
            <button disabled={!link.trim()}>
              Join <ArrowRight />
            </button>
          </form>
          <div className="error">{error}</div>
        </section>
        <div className="art">
          <div className="poster">
            <div className="stamp">
              <span className="dot" /> 12:48
            </div>
            <div className="ai-pill-float">
              <Sparkles size={14} /> AI Captions &amp; Filters
            </div>
            <div className="demo">
              <Mic />
              <Video />
              <Wand2 />
              <PhoneOff />
            </div>
          </div>
          <div className="mini">A</div>
          <div className="wave">
            {[8, 16, 27, 13, 21, 34, 24, 11, 18, 9].map((h, i) => (
              <b key={i} style={{ height: h }} />
            ))}
          </div>
        </div>
      </main>
      <footer>
        <span>
          <Users /> Two seats per room
        </span>
        <span>
          <ShieldCheck /> No account needed
        </span>
        <span>
          <Sparkles /> Live filters &amp; AI notes
        </span>
        <span>
          <Clock3 /> Links expire in 24 hours
        </span>
      </footer>
    </>
  );
}

function Tile({ stream, person, self = false, badge = "", children }) {
  const ref = useRef();
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.srcObject = stream;
    if (stream)
      v.play()
        .then(() => setBlocked(false))
        .catch(() => setBlocked(true));
  }, [stream]);

  return (
    <div className={"tile " + (self ? "self" : "")}>
      <video
        muted={self}
        autoPlay
        playsInline
        ref={ref}
        style={{ opacity: stream && person.cam ? 1 : 0 }}
      />
      {(!stream || !person.cam) && (
        <div className="avatar">
          {person.name.trim()[0]?.toUpperCase() || "?"}
        </div>
      )}
      {badge && person.cam && <div className="fx-badge">{badge}</div>}
      <div className="tag">
        {!person.mic && <MicOff />}
        {self ? "You" : person.name}
      </div>
      {blocked && (
        <button
          onClick={() => ref.current.play().then(() => setBlocked(false))}
        >
          <Volume2 />
          Play media
        </button>
      )}
      {children}
    </div>
  );
}

function EffectsControls({
  fx,
  onChange,
  lightingTip,
  cameraOn,
  compact = false,
  onClose,
}) {
  return (
    <div className={"fx-panel" + (compact ? " compact" : "")}>
      <div className="fx-head">
        <strong>
          <Wand2 size={16} /> Filters &amp; AI Lighting
        </strong>
        {onClose && (
          <button
            className="icon-btn"
            aria-label="Close filters"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        )}
      </div>

      <div className="fx-grid" role="radiogroup" aria-label="Video filters">
        {FILTERS.map((f) => {
          const active = fx.filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={"fx-chip" + (active ? " active" : "")}
              onClick={() => onChange({ filter: f.id })}
            >
              <i style={{ background: f.swatch }} />
              <span>{f.label}</span>
            </button>
          );
        })}
      </div>

      <div className="fx-options">
        <button
          type="button"
          className={"fx-toggle" + (fx.autoLight ? " active" : "")}
          onClick={() => onChange({ autoLight: !fx.autoLight })}
        >
          <Sun size={16} />
          <span>AI Auto-Light</span>
          <b>{fx.autoLight ? "On" : "Off"}</b>
        </button>

        {fx.filter !== "none" && (
          <label className="fx-slider">
            <span>
              Intensity <b>{fx.strength}%</b>
            </span>
            <input
              type="range"
              min={10}
              max={100}
              value={fx.strength}
              onChange={(e) => onChange({ strength: Number(e.target.value) })}
            />
          </label>
        )}
      </div>

      <div className={"light-coach " + (lightingTip?.status || "idle")}>
        <Lightbulb size={14} />
        <span>
          {cameraOn
            ? lightingTip
              ? `${lightingTip.label} (${lightingTip.brightness}% luma)`
              : "Turn on a filter or AI Auto-Light to analyze lighting."
            : "Turn on your camera to preview filters and lighting tips."}
        </span>
      </div>
    </div>
  );
}

function Room() {
  const [phase, phaseTo] = useState("Checking invitation…"),
    [name, setName] = useState(""),
    [err, warn] = useState("");
  const [media, setMedia] = useState({ cam: false, mic: false }),
    [pending, setPending] = useState(false);
  const [peer, setPeer] = useState(null),
    [remote, setRemote] = useState(null),
    [status, setStatus] = useState("Joining");
  const [role, setRole] = useState(""),
    [copied, setCopied] = useState(false);
  const [drawer, setDrawer] = useState(null); // null | "chat" | "ai"
  const [showFx, setShowFx] = useState(false);
  const [fx, setFx] = useState({ filter: "none", strength: 85, autoLight: false });
  const [lightingTip, setLightingTip] = useState(null);
  const [selfStream, setSelfStream] = useState(null);

  const [msgs, setMsgs] = useState([]),
    [draft, type] = useState(""),
    [sending, setSending] = useState(false),
    [unread, flag] = useState(false);

  const [captionsOn, setCaptionsOn] = useState(false);
  const [captions, setCaptions] = useState([]);
  const [liveLines, setLiveLines] = useState({}); // { self?: {speaker, text}, peer?: {speaker, text} }
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiMarkdown, setAiMarkdown] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [notesCopied, setNotesCopied] = useState(false);

  const rawLocal = useRef(new MediaStream()),
    outgoing = useRef(new MediaStream()),
    processor = useRef(null),
    captioner = useRef(null),
    socket = useRef(),
    rtc = useRef(),
    list = useRef(),
    payload = useRef(),
    enabled = useRef(media),
    fxRef = useRef(fx),
    token = useRef(""),
    mounted = useRef(true);

  if (!processor.current) processor.current = createVideoProcessor();

  const analysis = useMemo(
    () => analyzeConversation(msgs, captions, role),
    [msgs, captions, role],
  );
  const quickReplies = useMemo(() => suggestReplies(msgs, role), [msgs, role]);
  const privacy = useMemo(() => detectSensitiveInfo(draft), [draft]);

  function refreshSelfStream() {
    setSelfStream(new MediaStream(outgoing.current.getTracks()));
  }

  async function syncVideoPipeline(nextCfg = fxRef.current) {
    fxRef.current = nextCfg;
    const rawVideo = rawLocal.current.getVideoTracks()[0] || null;
    const activeVideo = await processor.current.apply(
      rawVideo,
      nextCfg,
      (tip) => {
        if (mounted.current) setLightingTip(tip);
      },
    );
    outgoing.current.getVideoTracks().forEach((t) => outgoing.current.removeTrack(t));
    if (activeVideo) outgoing.current.addTrack(activeVideo);
    refreshSelfStream();
    await rtc.current?.attach("video", activeVideo || null);
  }

  function updateFx(patch) {
    const next = { ...fxRef.current, ...patch };
    setFx(next);
    syncVideoPipeline(next);
  }

  function reset() {
    rtc.current?.close();
    rtc.current = null;
    setRemote(null);
    setPeer(null);
  }

  function stop() {
    mounted.current = false;
    captioner.current?.stop();
    captioner.current = null;
    processor.current?.stop();
    socket.current?.disconnect();
    rtc.current?.close();
    rawLocal.current.getTracks().forEach((t) => t.stop());
    outgoing.current.getTracks().forEach((t) => t.stop());
  }

  function finish(reason) {
    stop();
    warn("");
    phaseTo(reason);
  }

  useEffect(() => {
    request("/" + room)
      .then((res) => {
        if (!res.ok)
          return phaseTo(
            res.status === 404
              ? "This link is invalid or expired."
              : "Room unavailable.",
          );
        token.current = sessionStorage.getItem(room) || crypto.randomUUID();
        sessionStorage.setItem(room, token.current);
        phaseTo("lobby");
      })
      .catch(() => phaseTo("Check your connection and browser storage."));
    window.addEventListener("pagehide", stop);
    return () => {
      stop();
      window.removeEventListener("pagehide", stop);
    };
  }, []);

  useEffect(() => {
    if (drawer === "chat") {
      flag(false);
      if (list.current) list.current.scrollTop = list.current.scrollHeight;
    }
  }, [msgs, drawer]);

  useEffect(() => {
    if (!captionsOn) {
      captioner.current?.stop();
      captioner.current = null;
      setLiveLines((prev) => ({ ...prev, self: null }));
      return;
    }
    if (!supportsSpeechRecognition()) {
      warn("Live captions aren't supported in this browser. Try Chrome or Edge.");
      setCaptionsOn(false);
      return;
    }
    captioner.current = startCaptions({
      onInterim(text) {
        if (!mounted.current) return;
        setLiveLines((prev) => ({
          ...prev,
          self: text ? { speaker: "You", text } : null,
        }));
        if (text && socket.current?.connected) {
          socket.current.emit("caption", { text, final: false });
        }
      },
      onFinal(text) {
        if (!mounted.current) return;
        const entry = {
          id: crypto.randomUUID(),
          self: true,
          speaker: "You",
          text,
          final: true,
          at: new Date().toISOString(),
        };
        setCaptions((prev) => [...prev.slice(-120), entry]);
        setLiveLines((prev) => ({ ...prev, self: null }));
        if (socket.current?.connected) {
          socket.current.emit("caption", { text, final: true });
        }
      },
      onError(message) {
        if (!mounted.current) return;
        warn(message);
        setCaptionsOn(false);
      },
    });
    return () => {
      captioner.current?.stop();
      captioner.current = null;
    };
  }, [captionsOn]);

  async function toggle(kind) {
    if (pending) return;
    setPending(true);
    warn("");
    const key = kind === "video" ? "cam" : "mic";
    function update(on) {
      enabled.current = { ...enabled.current, [key]: on };
      setMedia(enabled.current);
      if (socket.current?.connected)
        socket.current.emit("media", enabled.current);
    }
    try {
      const prev = rawLocal.current.getTracks().find((t) => t.kind === kind);
      if (prev) {
        rawLocal.current.removeTrack(prev);
        prev.stop();
        if (kind === "audio") {
          outgoing.current.getAudioTracks().forEach((t) => outgoing.current.removeTrack(t));
          refreshSelfStream();
          await rtc.current?.attach("audio", null);
        } else {
          await syncVideoPipeline();
        }
        update(false);
      } else {
        const track = (
          await navigator.mediaDevices.getUserMedia({ [kind]: true })
        ).getTracks()[0];
        if (!mounted.current) {
          track.stop();
          return;
        }
        rawLocal.current.addTrack(track);
        update(true);
        track.onended = () => {
          rawLocal.current.removeTrack(track);
          if (kind === "audio") {
            outgoing.current.getAudioTracks().forEach((t) => outgoing.current.removeTrack(t));
            refreshSelfStream();
            rtc.current?.attach("audio", null);
          } else {
            syncVideoPipeline();
          }
          update(false);
          warn("Device disconnected. Turn it on again to retry.");
        };
        if (kind === "audio") {
          outgoing.current.getAudioTracks().forEach((t) => outgoing.current.removeTrack(t));
          outgoing.current.addTrack(track);
          refreshSelfStream();
          await rtc.current?.attach("audio", track);
        } else {
          await syncVideoPipeline();
        }
      }
    } catch {
      warn(
        (key === "cam" ? "Camera" : "Microphone") +
          " unavailable. Check browser permissions and device use, then retry. You can still chat.",
      );
    } finally {
      setPending(false);
    }
  }

  function add(rows) {
    setMsgs((old) =>
      Array.from(new Map([...old, ...rows].map((m) => [m._id, m])).values())
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .slice(-100),
    );
  }

  function join(e) {
    e.preventDefault();
    if (!name.trim()) return;
    phaseTo("call");
    warn("");
    const s = (socket.current = io({
      auth: { id: room, name: name.trim(), token: token.current },
      autoConnect: false,
    }));
    let iceServers;
    s.on("ready", (data) => {
      setRole(data.role);
      setAiEnabled(Boolean(data.aiEnabled));
      iceServers = data.iceServers;
      s.emit("media", enabled.current);
      request("/" + room + "/messages", {
        headers: { Authorization: "Bearer " + token.current },
      })
        .then((r) => r.json())
        .then(add)
        .catch(() => warn("Chat history unavailable. Rejoin to reload it."));
    });
    s.on("pair", (pair) => {
      reset();
      setPeer(pair.peer);
      setStatus(pair.peer ? "Connecting" : "Waiting for guest");
      if (pair.peer)
        rtc.current = connectPeer(
          s,
          pair,
          iceServers,
          outgoing.current,
          setRemote,
          setStatus,
        );
    });
    s.on("media", setPeer);
    s.on("caption", (data) => {
      if (!data?.text) return;
      if (data.final) {
        setCaptions((prev) => [
          ...prev.slice(-120),
          { id: crypto.randomUUID(), self: false, ...data },
        ]);
        setLiveLines((prev) => ({ ...prev, peer: null }));
      } else {
        setLiveLines((prev) => ({
          ...prev,
          peer: { speaker: data.speaker, text: data.text },
        }));
      }
    });
    s.on("chat", (m) => {
      add([m]);
      flag(true);
    });
    s.on("disconnect", (reason) => {
      reset();
      setStatus(
        reason === "io server disconnect" ? "Disconnected" : "Reconnecting",
      );
    });
    s.on("connect_error", (e) => {
      if (!s.active) finish(e.message);
      else setStatus("Reconnecting");
    });
    s.on("ended", () => finish("Meeting ended"));
    s.on("replaced", () => finish("Your seat opened in another tab."));
    s.connect();
  }

  function emitMessage(text) {
    if (!text.trim() || sending) return;
    if (payload.current?.body !== text)
      payload.current = { body: text, nonce: crypto.randomUUID() };
    setSending(true);
    warn("");
    socket.current.timeout(7000).emit("chat", payload.current, (error, msg) => {
      setSending(false);
      if (error || !msg)
        return warn("Message unconfirmed. Retry to resend safely.");
      add([msg]);
      type("");
      payload.current = null;
    });
  }

  function send(e) {
    e.preventDefault();
    emitMessage(draft);
  }

  async function runGeminiSummary() {
    if (!aiEnabled || aiBusy) return;
    setAiBusy(true);
    try {
      const transcript = [
        ...msgs.map((m) => `${m.role === role ? "You" : m.name}: ${m.body}`),
        ...captions.map((c) => `${c.speaker}: ${c.text}`),
      ].join("\n");
      const res = await request("/" + room + "/summarize", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token.current,
        },
        body: JSON.stringify({ transcript }),
      });
      const data = await res.json();
      if (data.mode === "gemini" && data.markdown) setAiMarkdown(data.markdown);
      else setAiMarkdown("");
    } catch {
      setAiMarkdown("");
    } finally {
      setAiBusy(false);
    }
  }

  async function copyNotes() {
    const text =
      aiMarkdown || formatMeetingNotes(analysis, captions, msgs, role);
    try {
      await navigator.clipboard.writeText(text);
      setNotesCopied(true);
      setTimeout(() => setNotesCopied(false), 2000);
    } catch {
      window.prompt("Copy meeting notes", text);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      window.prompt("Copy this invitation", url);
    }
  }

  const invite = (
    <button onClick={copy}>
      {copied ? <Check /> : <Copy />}
      {copied ? "Copied" : "Copy invite"}
    </button>
  );

  const buttons = ["audio", "video"].map((kind, i) => {
    const on = i ? media.cam : media.mic,
      Icon = i ? (on ? Video : VideoOff) : on ? Mic : MicOff;
    const label =
      "Turn " + (on ? "off " : "on ") + (i ? "camera" : "microphone");
    return (
      <button
        key={kind}
        className={on ? "on" : "off"}
        disabled={pending}
        aria-label={label}
        title={label}
        onClick={() => toggle(kind)}
      >
        <Icon />
      </button>
    );
  });

  const activeFxLabel =
    fx.filter !== "none"
      ? getFilter(fx.filter).label
      : fx.autoLight
        ? "Auto-Light"
        : "";
  const self = { name, ...media };
  const activeCaptions = [liveLines.peer, liveLines.self].filter(Boolean);

  if (phase === "lobby")
    return (
      <>
        <Header />
        <main className="lobby">
          <div className="lobby-media">
            <Tile self stream={selfStream} person={self} badge={activeFxLabel}>
              <div className="bar">{buttons}</div>
            </Tile>
            <EffectsControls
              fx={fx}
              onChange={updateFx}
              lightingTip={lightingTip}
              cameraOn={media.cam}
              compact
            />
          </div>
          <section>
            <small>DEVICE CHECK</small>
            <h2>Ready to join?</h2>
            <p>Mic and camera start off. Try filters and AI Auto-Light before joining.</p>
            <form onSubmit={join}>
              <label>
                Your name
                <input
                  autoComplete="given-name"
                  maxLength={40}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your name"
                />
              </label>
              <button className="primary" disabled={!name.trim() || pending}>
                Join room <ArrowRight />
              </button>
            </form>
            {invite}
            <div className="error">{err}</div>
            <p className="note">
              Your seat stays in this tab. Keep it open to rejoin. Chat is
              stored for up to 24 hours from room creation.
            </p>
          </section>
        </main>
      </>
    );

  if (phase !== "call")
    return (
      <>
        <Header />
        <center>
          <h2>{phase}</h2>
          {!phase.includes("…") && (
            <>
              {(phase === "You left the room" ||
                phase.includes("unavailable") ||
                phase.includes("connection")) && (
                <button className="primary" onClick={() => location.reload()}>
                  Try again
                </button>
              )}
              <a href="/">Back home</a>
            </>
          )}
        </center>
      </>
    );

  return (
    <div className="call">
      <header>
        <Brand />
        <span>
          {status === "Connected" && <i className="dot" />}
          {status}
        </span>
        {invite}
      </header>
      <div className="body">
        <div className="stage">
          {peer ? (
            <Tile person={peer} stream={remote} />
          ) : (
            <div className="waiting">
              <Users />
              <h2>
                {status === "Waiting for guest"
                  ? "Waiting for the other person"
                  : status}
              </h2>
              <p>
                {status === "Waiting for guest"
                  ? "Share your invite link to meet here."
                  : "Check your network if this takes too long."}
              </p>
              {invite}
            </div>
          )}

          {activeCaptions.length > 0 && (
            <div className="captions-overlay" aria-live="polite">
              {activeCaptions.map((c, idx) => (
                <div key={idx} className="caption-line">
                  <b>{c.speaker}:</b> {c.text}
                </div>
              ))}
            </div>
          )}

          {showFx && (
            <div className="fx-popover">
              <EffectsControls
                fx={fx}
                onChange={updateFx}
                lightingTip={lightingTip}
                cameraOn={media.cam}
                onClose={() => setShowFx(false)}
              />
            </div>
          )}

          <Tile person={self} stream={selfStream} self badge={activeFxLabel} />
        </div>

        {drawer === "chat" && (
          <aside>
            <div className="aside-tabs">
              <button className="active" onClick={() => setDrawer("chat")}>
                <MessageSquare size={16} /> Chat
              </button>
              <button onClick={() => setDrawer("ai")}>
                <Sparkles size={16} /> AI Notes
              </button>
              <button
                className="icon-btn"
                aria-label="Close panel"
                onClick={() => setDrawer(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="messages" ref={list}>
              {!msgs.length && <p>Start the conversation.</p>}
              {msgs.map((m) => (
                <article key={m._id}>
                  <strong>{m.role === role ? "You" : m.name}</strong>{" "}
                  <time>
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                  <div>{m.body}</div>
                </article>
              ))}
            </div>

            {quickReplies.length > 0 && (
              <div className="smart-replies" aria-label="AI smart replies">
                <span className="sr-label">
                  <Sparkles size={12} /> Quick replies
                </span>
                <div>
                  {quickReplies.map((r) => (
                    <button
                      key={r}
                      type="button"
                      disabled={sending}
                      onClick={() => emitMessage(r)}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {privacy.hasSensitive && (
              <div className="privacy-guard">
                <ShieldAlert size={15} />
                <span>
                  Detected{" "}
                  {privacy.findings.map((f) => f.label).join(", ")} in draft.
                </span>
                <button type="button" onClick={() => type(privacy.redacted)}>
                  Redact
                </button>
              </div>
            )}

            <form onSubmit={send}>
              <input
                disabled={sending}
                placeholder="Write a message"
                value={draft}
                maxLength={1500}
                onChange={(e) => type(e.target.value)}
              />
              <button aria-label="Send" disabled={sending || !draft.trim()}>
                <Send />
              </button>
            </form>
          </aside>
        )}

        {drawer === "ai" && (
          <aside className="ai-aside">
            <div className="aside-tabs">
              <button onClick={() => setDrawer("chat")}>
                <MessageSquare size={16} /> Chat
              </button>
              <button className="active" onClick={() => setDrawer("ai")}>
                <Sparkles size={16} /> AI Notes
              </button>
              <button
                className="icon-btn"
                aria-label="Close panel"
                onClick={() => setDrawer(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="ai-toolbar">
              <span className="ai-mode-badge">
                <Sparkles size={12} />
                {aiMarkdown ? "Gemini summary" : "On-device AI"}
              </span>
              <div className="ai-actions">
                {aiEnabled && !analysis.empty && (
                  <button
                    type="button"
                    disabled={aiBusy}
                    onClick={runGeminiSummary}
                    title="Enhance summary with Gemini"
                  >
                    <RefreshCw size={14} className={aiBusy ? "spin" : ""} />
                    {aiBusy ? "…" : "Enhance"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={analysis.empty}
                  onClick={copyNotes}
                >
                  {notesCopied ? <Check size={14} /> : <Copy size={14} />}
                  {notesCopied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>

            <div className="ai-scroll">
              {analysis.empty ? (
                <div className="ai-empty">
                  <FileText size={28} />
                  <strong>No notes yet</strong>
                  <p>
                    Turn on <b>CC</b> captions or send chat messages to build a
                    live summary, action items, and topics automatically.
                  </p>
                </div>
              ) : (
                <>
                  <div className="ai-stats">
                    <span>
                      Tone: <b>{analysis.sentiment.label}</b>
                    </span>
                    <span>
                      Turns: <b>{analysis.stats.totalTurns}</b>
                    </span>
                    <span>
                      Words: <b>{analysis.stats.wordCount}</b>
                    </span>
                  </div>

                  {aiMarkdown ? (
                    <section className="ai-section">
                      <h4>AI Summary</h4>
                      <pre className="ai-md">{aiMarkdown}</pre>
                    </section>
                  ) : (
                    <>
                      {analysis.topics.length > 0 && (
                        <section className="ai-section">
                          <h4>Topics</h4>
                          <div className="topic-chips">
                            {analysis.topics.map((t) => (
                              <span key={t.word}>
                                {t.word} <b>{t.count}</b>
                              </span>
                            ))}
                          </div>
                        </section>
                      )}

                      <section className="ai-section">
                        <h4>Summary</h4>
                        <ul>
                          {analysis.summary.map((s, i) => (
                            <li key={i}>
                              <b>{s.speaker}:</b> {s.text}
                            </li>
                          ))}
                        </ul>
                      </section>

                      {analysis.actionItems.length > 0 && (
                        <section className="ai-section">
                          <h4>Action Items</h4>
                          <ul>
                            {analysis.actionItems.map((a, i) => (
                              <li key={i}>
                                <b>{a.speaker}:</b> {a.text}
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}

                      {analysis.questions.length > 0 && (
                        <section className="ai-section">
                          <h4>Open Questions</h4>
                          <ul>
                            {analysis.questions.map((q, i) => (
                              <li key={i}>
                                <b>{q.speaker}:</b> {q.text}
                              </li>
                            ))}
                          </ul>
                        </section>
                      )}
                    </>
                  )}

                  {captions.length > 0 && (
                    <section className="ai-section">
                      <h4>Live Transcript ({captions.length})</h4>
                      <div className="transcript-list">
                        {captions.slice(-20).map((c) => (
                          <div key={c.id}>
                            <b>{c.speaker}:</b> {c.text}
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>
          </aside>
        )}
      </div>
      {status === "Connection failed" && (
        <div className="error">
          Media connection failed. Retry or change networks. Chat is still
          available.
        </div>
      )}
      {err && <div className="error">{err}</div>}
      <div className="bar">
        {buttons}
        <button
          className={showFx || activeFxLabel ? "accent" : ""}
          title="Filters & AI lighting"
          aria-label="Filters and AI lighting"
          aria-pressed={showFx}
          onClick={() => setShowFx((v) => !v)}
        >
          <Wand2 />
        </button>
        <button
          className={captionsOn ? "accent" : ""}
          title="Live AI captions"
          aria-label="Live AI captions"
          aria-pressed={captionsOn}
          onClick={() => setCaptionsOn((v) => !v)}
        >
          <Subtitles />
        </button>
        <button
          className={drawer === "chat" ? "accent" : ""}
          title="Chat"
          aria-label="Chat"
          onClick={() => setDrawer((d) => (d === "chat" ? null : "chat"))}
        >
          <MessageSquare />
          {unread && drawer !== "chat" && <b className="dot" />}
        </button>
        <button
          className={drawer === "ai" ? "accent" : ""}
          title="AI meeting notes"
          aria-label="AI meeting notes"
          onClick={() => setDrawer((d) => (d === "ai" ? null : "ai"))}
        >
          <Sparkles />
        </button>
        {status !== "Connected" && (
          <button
            aria-label="Retry connection"
            title="Retry connection"
            onClick={() =>
              socket.current.connected
                ? socket.current.emit("retry")
                : socket.current.connect()
            }
          >
            <RefreshCw />
          </button>
        )}
        <button className="red" onClick={() => finish("You left the room")}>
          <PhoneOff />
          Leave
        </button>
        {role === "host" && (
          <button
            className="end"
            onClick={() =>
              confirm("End this room for both people?") &&
              socket.current.timeout(5000).emit("end", (e, ok) => {
                if (e || !ok)
                  warn("End unconfirmed. Check connection and retry.");
              })
            }
          >
            End for all
          </button>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")).render(room ? <Room /> : <Home />);
