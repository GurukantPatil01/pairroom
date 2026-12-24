// One designated offerer, one connection per pairing. Keep both transceivers
// even without devices so a user can enable media later without renegotiation.
export function connectPeer(
  socket,
  pair,
  iceServers,
  stream,
  onStream,
  status,
) {
  const pc = new RTCPeerConnection({ iceServers });
  const senders = {};
  const pending = [];
  const remote = new MediaStream();
  let closed = false,
    timer,
    chain = Promise.resolve();
  const deadline = setTimeout(() => {
    if (!closed && pc.connectionState !== "connected")
      status("Connection failed");
  }, 20000);
  const send = (payload) => {
    if (!closed && socket.connected)
      socket.emit("signal", { epoch: pair.epoch, ...payload });
  };
  const fail = () => {
    if (!closed) status("Connection failed");
  };
  function attach(kind, customTrack) {
    const track =
      customTrack !== undefined
        ? customTrack
        : stream.getTracks().find((t) => t.kind === kind);
    return senders[kind]?.replaceTrack(track || null);
  }
  async function setup() {
    for (const kind of ["audio", "video"]) {
      const t = pair.offer
        ? pc.addTransceiver(kind, { direction: "sendrecv" })
        : pc.getTransceivers().find((t) => t.receiver.track.kind === kind);
      t.direction = "sendrecv";
      senders[kind] = t.sender;
      await attach(kind);
    }
    await pc.setLocalDescription();
    send({ description: pc.localDescription });
  }
  pc.ontrack = ({ track }) => {
    remote.addTrack(track);
    onStream(remote);
  };
  pc.onicecandidate = ({ candidate }) => {
    if (candidate) send({ candidate });
  };
  pc.onconnectionstatechange = () => {
    if (closed) return;
    clearTimeout(timer);
    if (pc.connectionState === "connected") {
      clearTimeout(deadline);
      status("Connected");
    } else if (["failed", "disconnected"].includes(pc.connectionState)) {
      status("Reconnecting");
      timer = setTimeout(() => socket.emit("retry"), 3500);
    }
  };
  function receive({ epoch, description, candidate } = {}) {
    if (epoch !== pair.epoch) return;
    chain = chain
      .then(async () => {
        if (closed) return;
        if (
          description &&
          description.type === (pair.offer ? "answer" : "offer")
        ) {
          await pc.setRemoteDescription(description);
          if (!pair.offer) await setup();
          while (pending.length) await pc.addIceCandidate(pending.shift());
        } else if (candidate) {
          if (pc.remoteDescription) await pc.addIceCandidate(candidate);
          else pending.push(candidate);
        }
      })
      .catch(fail);
  }
  socket.on("signal", receive);
  if (pair.offer) chain = setup().catch(fail);
  return {
    attach,
    close() {
      closed = true;
      clearTimeout(deadline);
      clearTimeout(timer);
      socket.off("signal", receive);
      pc.close();
    },
  };
}
