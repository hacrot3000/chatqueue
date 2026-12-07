# Firefox Add-ons listing — English

This document contains the proposed listing metadata for ChatQueue 0.9.60. The Mozilla Add-ons (AMO) listing is maintained separately from the extension manifest. To publish this text, an authorized listing owner must enter it in the AMO Developer Hub for the English locale. Committing this document does not update the public AMO listing.

## Homepage

https://github.com/hacrot3000/chatqueue/

## Summary

Queue and repeat ChatGPT prompts, schedule sends, automatically continue in new chats, stop on completion, manage saved prompts, and export conversations as Markdown or ZIP.

## Detailed description

ChatGPT Queue Sender — ChatQueue

ChatQueue is a local-first Firefox extension that adds a message queue, workflow automation, response completion alerts and conversation management tools to the ChatGPT website.

Prepare multiple prompts in advance. ChatQueue waits for the current ChatGPT response to finish before submitting the next prompt through the website's existing interface. You can continue other work while the queue runs, receive a notification when a response finishes, and manage long-running tasks without repeatedly returning to ChatGPT to send another message.

ChatQueue is useful for software development, iterative code review, research, document preparation, batch prompt processing and other multi-step workflows.

**Queue management**
- Add multiple prompts to a conversation-specific queue, with a default capacity of 10 entries configurable from 1 to 500.
- Repeat a message 1–1,000 times, or select Unlimited for continuous repetition.
- Add prompts from the ChatGPT input or enter them in the Queue Manager when the input is empty.
- Edit, copy, delete and reorder pending messages. Pending entries can be edited and reordered during active runs, subject to submission safety checks.
- View progress and waiting states, stop future sends, resume or retry, and preserve remaining messages and repeat counts across page reloads.
- Run independent queues in different conversations, with ownership checks designed to prevent competing sends in the same conversation.

**Automation and long-running workflows**
- Schedule the start of a queue or create separate one-time scheduled messages.
- Continue in a new conversation when ChatGPT reaches its context limit, using a configured Start new conversation message and preserving remaining queue entries.
- Recover interrupted conversation transfers without intentionally replaying an uncertain submission.
- Enable Auto Stop to stop future queued sends when a completed AI response ends with the configured completion marker [CHATQUEUE:DONE].
- Support recognized Chat and Work completion states, and attempt to select High reasoning effort on supported interfaces.

**Response alerts**
- Detect completion of manually submitted and queued messages.
- Enable or disable completion alerts, locally generated sounds and Firefox/system notifications.
- Optionally restrict alerts to inactive ChatGPT tabs, return to the relevant conversation from a notification, and test notification settings.

**Conversation tools**
- Manage reusable saved prompts with local backup and import.
- Export conversations as Markdown or ZIP archives with available attachments.
- Generate editable conversation handoff instructions and access recent response files.
- Manage queue, rollover, automation and tools in a unified side drawer with light and dark theme support.

**Privacy and security**

Queue entries, saved prompts, schedules and extension settings are stored locally in Firefox extension storage. ChatQueue does not require an OpenAI API key, use a developer-operated backend, or include analytics or telemetry. It submits user-authorized prompts through ChatGPT's existing interface; conversation exports and file downloads may use ChatGPT's authenticated endpoints and authorized file hosts. Diagnostics are local and structural, and can be exported by the user for troubleshooting.

Firefox notification permission is declared in the extension manifest. Users can enable or disable completion alerts in the extension settings. Alert sounds are generated locally.

**Important limitations**

ChatQueue is an independent third-party extension, not an official OpenAI product. It does not bypass sign-in, subscription requirements, model permissions, usage limits or other platform restrictions. Scheduled sends and automatic continuation depend on the browser, available network connection and ChatGPT's current interface. The extension cannot guarantee uninterrupted execution when the browser or device is suspended. Interface changes may require compatibility updates. Desktop Firefox is the primary supported platform; Android and Chromium compatibility are not comprehensively verified.

Source code, installation instructions and issue reporting:
https://github.com/hacrot3000/chatqueue/
