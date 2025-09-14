const makeWASocket = require("@whiskeysockets/baileys").default;
const { useMultiFileAuthState } = require("@whiskeysockets/baileys");
const express = require("express");
const fetch = require("node-fetch");

// Python service URL from Step 2:
const PYTHON_BOT_URL = process.env.PYTHON_BOT_URL || "http://localhost:8000/incoming";
const PORT = process.env.PORT || 3001;
// Trigger only on "!bot ..." or "@bot ..."
const BOT_REGEX = /(^!bot\b)|(@bot\b)/i;

(async () => {
  const { state, saveCreds } = await useMultiFileAuthState("./auth");
  const sock = makeWASocket({ auth: state, printQRInTerminal: true });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("messages.upsert", async ({ messages }) => {
    const m = messages?.[0];
    if (!m) return;

    const jid = m.key?.remoteJid || "";
    const isGroup = jid.endsWith("@g.us");

    const text =
      m.message?.conversation ||
      m.message?.extendedTextMessage?.text ||
      m.message?.imageMessage?.caption ||
      "";

    if (!isGroup || !text) return;
    if (!BOT_REGEX.test(text)) return;

    const cleaned = text.replace(/^!bot\s*/i, "").trim();

    try {
      const res = await fetch(PYTHON_BOT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: jid, text: cleaned || text })
      });
      const data = await res.json();
      const reply = data?.reply || "…";
      await sock.sendMessage(jid, { text: reply });
    } catch (e) {
      console.error("Bridge error:", e.message);
    }
  });

  // Optional: tiny API to send to a group manually
  const app = express();
  app.use(express.json());
  app.post("/send", async (req, res) => {
    const { groupId, message } = req.body || {};
    if (!groupId || !message) return res.status(400).json({ error: "groupId & message required" });
    try {
      await sock.sendMessage(groupId, { text: message });
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.listen(PORT, () => console.log("WA-Bridge listening on", PORT));
})();
