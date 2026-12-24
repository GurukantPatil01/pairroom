import { test } from "node:test";
import assert from "node:assert/strict";
import { io } from "socket.io-client";
import { once } from "node:events";
import { randomUUID } from "node:crypto";

const url = process.env.BASE_URL || "http://localhost:3000";
const rooms = url + "/api/rooms";
test(
  "two seats, private chat, idempotent delivery, recovery and closure",
  { timeout: 25000 },
  async (t) => {
    const created = await fetch(rooms, { method: "POST" });
    assert.equal(created.status, 201);
    const { id, token } = await created.json();
    const api = rooms + "/" + id;
    function open(key) {
      const s = io(url, {
        forceNew: true,
        autoConnect: false,
        reconnection: false,
        auth: { id, token: key, name: "Test" },
      });
      t.after(() => s.disconnect());
      return new Promise((resolve) => {
        s.once("ready", ({ role }) => resolve({ s, key, role }));
        s.once("connect_error", (err) => resolve({ error: err.message }));
        s.connect();
      });
    }
    const host = await open(token);
    assert.equal(host.role, "host");
    const claims = await Promise.all([open(randomUUID()), open(randomUUID())]);
    assert.equal(claims.filter((c) => c.role === "guest").length, 1);
    assert.match(claims.find((c) => c.error).error, /full/);
    const guest = claims.find((c) => c.role);
    const auth = { headers: { Authorization: "Bearer " + guest.key } };
    assert.equal((await fetch(api + "/messages")).status, 403);
    const packet = { nonce: randomUUID(), body: "hello" };
    const arrived = once(guest.s, "chat");
    const msg = await host.s.timeout(3000).emitWithAck("chat", packet);
    assert.equal((await arrived)[0].body, "hello");
    assert.equal(
      (await host.s.timeout(3000).emitWithAck("chat", packet))._id,
      msg._id,
    );
    guest.s.disconnect();
    assert.match((await open(randomUUID())).error, /full/);
    const back = await open(guest.key);
    assert.equal(back.role, "guest");
    assert.equal(
      (await (await fetch(api + "/messages", auth)).json()).length,
      1,
    );
    assert.equal(
      (await (await fetch(api + "/participants", auth)).json()).length,
      2,
    );
    const ended = once(back.s, "ended");
    assert.equal(await host.s.timeout(3000).emitWithAck("end"), true);
    await ended;
    assert.equal((await fetch(api)).status, 404);
    assert.equal((await fetch(api + "/messages", auth)).status, 403);
  },
);
