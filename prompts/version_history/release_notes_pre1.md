# Eva Assistant v1.0.0-pre1 Release Notes

This release marks the migration from the previous browser-automation driver to a lightweight, direct WhatsApp Web protocol client with vision capabilities.

## Changelog

### 🌐 Direct Protocol Client (Baileys Integration)
*   **Baileys Protocol Driver**: Replaced the legacy Playwright browser automation framework with direct WebSocket protocol communication (`@whiskeysockets/baileys`).
*   **Authentication Flow**: Implemented multi-file auth persistence stored under `./sessions/auth/` with terminal-rendered QR codes.

### 👁️ Vision Model Support
*   **Native Media Analysis**: Implemented automated media download and base64-encoding for photos, stickers, and video thumbnails.
*   **Vision Prompting**: Injected base64 image data directly into the local LLM chat completions endpoint for real-time visual QA.

### 💬 Forwarded Remote Alert Replies
*   **Alert Interceptor**: Introduced a quoted-message mapping system (`alert_mappings.json`). Direct contact alerts (`/contact`) sent to the owner can be replied to directly by quoting the alert notification. Responses are automatically mapped and forwarded back to the original source chat.

### 🧠 Quote-Reply Triggering
*   **Smart Conversation Quote Check**: Enabled the assistant to automatically respond to messages that quote its own outputs, even without name keywords, while preventing loop loops.
