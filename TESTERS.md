# Chat Mood: guide for testers

Thanks for testing Chat Mood! It adds a small badge to the top of your chats on **WhatsApp Web**. The badge shows an emoji and one line about how your last conversation with that person or group went.

**Everything stays on your computer.** The AI runs inside Chrome on your own machine. Nothing is sent to a server, not even to the developer. You only share something if you choose to send your feedback file (step 7), and that file is anonymised.

---

## 1. Check that your computer can run it (5 minutes)

You need:

- **Google Chrome on a computer** (Windows, Mac or Linux), **version 138 or newer**. Phones and tablets won't work. To check your version, open `chrome://settings/help`.
- **About 22 GB of free disk space** for Chrome's built-in AI model.
- **A reasonably strong computer**: a graphics card with more than 4 GB of memory, *or* 16 GB of RAM and 4 or more CPU cores.

To check whether Chrome's on-device AI works on your computer:

1. Type `chrome://on-device-internals` in the address bar and press Enter.
2. Open the **Model Status** tab.
   - If it shows a model and no errors, you're good.
   - If it says the device is not eligible (for example not enough disk space or a weak graphics card), Chat Mood still works, but only with simple keyword guesses (marked `[stub]`). Your feedback on those cards is less useful, so tell the developer.

Microsoft Edge loads the extension too, but its on-device AI support is different, so **use Chrome if you can**.

## 2. Download Chat Mood

You'll receive a file called **`chat-mood-<version>-chrome.zip`** (Edge users: `…-edge.zip`).

1. Make a folder that you'll keep, for example `Documents\Chat Mood`.
2. Unzip the file **into that folder**. Right-click → *Extract All…* on Windows; double-click on Mac.
3. **Don't delete or move this folder later.** Chrome runs Chat Mood from it.

## 3. Install it in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (switch at the top right).
3. Click **Load unpacked**.
4. Select the folder you unzipped into: the one that contains `manifest.json`.
5. Chat Mood appears in the list. Click the puzzle-piece icon in Chrome's toolbar and **pin** Chat Mood, so its icon is always visible.

Chrome may show a warning about "developer mode extensions" when it starts. That's normal for extensions installed this way; just close it.

## 4. Turn on the AI (one time)

1. Click the **Chat Mood** icon in the toolbar.
2. Under **AI status**, click **Download AI model**.
3. **Keep the popup open** until it says **Ready**. The model is a few GB. If the popup closes before that, open it again and click the button again.

## 5. Set your name (for group chats)

In the popup, under **Your name in group @mentions**, type your name as it appears when people @mention you on WhatsApp (just your first name is fine, e.g. `Ravi`). This lets Chat Mood notice when someone in a group asks you something.

## 6. Use WhatsApp Web and rate the cards

1. Open [web.whatsapp.com](https://web.whatsapp.com) and open a chat.
   - The first time, the badge may say **📖 Reading history…** for a few seconds while it scrolls up to read recent messages. Don't worry: it scrolls back. If you touch the chat, it stops.
2. After you leave a chat (or after 2 quiet minutes), the badge shows a card, e.g. *😫 Ravi was stressed about results; you reassured him.*
3. **Click the badge** to expand it. Then:
   - **👍** if the card is right.
   - **👎** if it's wrong. A small form opens: pick the **correct mood**, tick **"One-liner was wrong"** if the sentence was off, optionally type a better one, then click **Send**.

Please rate as many cards as you can, especially ones that are wrong. Both 👍 and 👎 help.

Optional: **Save anonymised conversation with feedback (for training)** (off by default). When it's on, each rating also keeps the messages that card was based on, with names replaced by *Me / Person1 / Person2…* and phone numbers, emails and links masked. This helps improve the model most, but it's your choice. You can turn it off at any time.

## 7. Send your feedback

1. Open the Chat Mood popup. The **Stats** section shows how many cards you've rated and how often they were right.
2. Click **Export feedback (JSON)**. A file like `chat-mood-feedback-20261210.json` is saved to your Downloads folder.
3. Send that file to the developer (WhatsApp, email…).

**What's in the file:** your ratings and corrections, the card text with names replaced, the mood, the language (English/Hinglish/Tenglish/mixed), whether it was a group, and a random tester ID (not linked to you). **No names, phone numbers or chats**, unless you turned on the optional conversation setting, and even then names, numbers, emails and links are replaced.

You can open the file in any text editor to see exactly what you're sending.

## 8. Update to a new version

1. Unzip the new zip **into the same folder as before**, replacing the old files.
2. Open `chrome://extensions` and click the **reload** button (↻) on Chat Mood.
3. Reload your WhatsApp Web tab.

Using the same folder keeps your cards, settings and ratings.

## 9. Delete everything

- **Delete only the data:** popup → **Delete all Chat Mood data**. This erases cards, ratings, settings and anything temporary.
- **Remove Chat Mood completely:** `chrome://extensions` → Chat Mood → **Remove**. Chrome deletes all its data. Then delete the folder.
- **The AI model** belongs to Chrome, not to Chat Mood, and Chrome manages it (for example, Chrome removes it if your disk gets nearly full). You can see its status at `chrome://on-device-internals`.

## Troubleshooting

- **No badge:** make sure "Show badge" is on in the popup, then reload the WhatsApp tab. Group chats only show a badge while "Include group chats" is on.
- **Cards start with `[stub]`:** the AI model isn't ready. Check **AI status** in the popup and `chrome://on-device-internals`.
- **"Analysis failed":** click the badge, then **Re-analyse**. If it keeps failing, tell the developer what the badge says.
- **"Can't read this chat":** WhatsApp probably changed its page. Tell the developer which date it started happening.
