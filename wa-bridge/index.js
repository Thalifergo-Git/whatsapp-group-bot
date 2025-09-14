const {
    default: makeWASocket,
    useMultiFileAuthState,
    fetchLatestBaileysVersion,
    DisconnectReason,
    Browsers
  } = require("@whiskeysockets/baileys");
  const express = require("express");
  const fetch = require("node-fetch");
  const qrcode = require("qrcode-terminal");
  
  const PYTHON_BOT_URL = process.env.PYTHON_BOT_URL || "http://localhost:8000/incoming";
  const PORT = process.env.PORT || 3001;
  const BOT_REGEX = /(^!bot\b)|(@bot\b)/i;
  
  async function start() {
    const { state, saveCreds } = await useMultiFileAuthState("./auth");
    const { version } = await fetchLatestBaileysVersion();
  
    const sock = makeWASocket({
      version,
      auth: state,
      browser: Browsers.macOS("Chrome")
    });
  
    sock.ev.on("creds.update", saveCreds);
  
    // QR + connection status
    sock.ev.on("connection.update", (u) => {
      const { qr, connection, lastDisconnect } = u;
      if (qr) {
        console.log("Scan this QR to link WhatsApp:");
        qrcode.generate(qr, { small: true });
      }
      if (connection) console.log("Connection status:", connection);
      if (lastDisconnect?.error) console.log("Last disconnect:", String(lastDisconnect.error));
  
      if (connection === "close") {
        const reason = lastDisconnect?.error?.output?.statusCode;
        const shouldReconnect = reason !== DisconnectReason.loggedOut;
        if (shouldReconnect) {
          console.log("Reconnecting...");
          start().catch(console.error);
        } else {
          console.log("Logged out. Delete ./auth to pair again.");
        }
      }
      if (connection === "open") {
        console.log("Connected to WhatsApp ✅");
      }
    });
  
    // Message handler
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
  
    // tiny outbound API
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
  }
  
  start().catch(console.error);
  