# GEN-RE Pathways WhatsApp bot: go-live guide

This bot implements the **GEN-RE WhatsApp Bot Prototype** exactly:
- A welcome with privacy text and an 18+ check.
- A 10-path menu: Internship, Job, Learn, Channel partner, Supply, Land, Invest, Buy, Events, Talk to a person.
- CV and company-profile uploads, and a land location pin.
- A review-and-edit summary, reference numbers (IN-0001 …) and STATUS.
- Hand-off to a person, BACK and MENU, a reminder after 2 hours of silence, and "Welcome back" the next day.

Everything lands in one Google Sheet.

## Two ways people start the chat

| Door | How | Cost |
|---|---|---|
| **Event QR / link** (main route in the prototype) | They scan a QR for `wa.me/91XXXXXXXXXX?text=Hi%2C%20I'm%20at%20GEN-RE` and press send | **Free** |
| Community post | Link with text `Hi, I attended GEN-RE` | **Free** |
| Website | Link with text `Hi, I want to work at Shivalik` (different greeting, no image) | **Free** |
| **You message them first** | Paid welcome template sent to people on the Contacts tab (`npm run admin -- send`) | About ₹0.12 as Utility, about ₹0.86 as Marketing (see step 2) |

Everything after the first message is free, because people reply within 24 hours.

**Do steps 1 and 2 first.** Template approval and the number setup are the only slow parts.

**Try it now, with no accounts:** run `npm run demo` and chat with the bot in your terminal.
Type a number to tap an option; `/cv` sends a PDF, `/pin` shares a location and `/sheet` shows what the sheet would contain.

`.env` already contains a random `VERIFY_TOKEN` and `ADMIN_TOKEN`. Reuse those two values in Meta (step 6) and Render (step 5).

---

## 1. Meta / WhatsApp setup (30–45 min)

1. **developers.facebook.com → My Apps → Create app → Business**, linked to Shivalik's Business portfolio.
2. **Add product → WhatsApp**. Under **API Setup → Add phone number**, add the business number and verify it by SMS or call.
   - The number **must not be active on the WhatsApp app**. If it is, delete that WhatsApp account first.
   - Display name: **Shivalik Group**.
3. Copy the **Phone number ID** → `WHATSAPP_PHONE_NUMBER_ID`.
4. **Permanent token**: business.facebook.com → Settings → Users → **System users** → Add (Admin) →
   Assign assets (the app and the WhatsApp account, full control) → **Generate token**.
   Set expiry to **Never**, with permissions `whatsapp_business_messaging` and `whatsapp_business_management` → `WHATSAPP_TOKEN`.
5. **App settings → Basic → App secret** → `APP_SECRET`.
6. **WhatsApp Manager → Payment settings → add a payment method**. This is only needed for the paid template.
7. Switch **App mode → Live**. This needs a Privacy Policy URL in App settings → Basic (shivalikgroup.com/privacy-policy).

## 2. Message templates

**Quickest:** put `WHATSAPP_BUSINESS_ACCOUNT_ID` (shown on WhatsApp → API Setup) in `.env`, then:
```powershell
npm run templates               # dry run: shows what exists and what's missing
npm run templates -- --confirm  # submits both templates below for approval
```
It submits them without the optional image header; add that in WhatsApp Manager if you want it.
Or create them by hand in WhatsApp Manager, as below.

### Welcome template (only if you'll message people first)

WhatsApp Manager → **Message templates → Create**

| Field | Value |
|---|---|
| Name | `genre_welcome` (must match `invite.templateName` in `src/content.js`) |
| Category | Utility (Meta may reclassify it as Marketing; see the note below) |
| Language | English (`en`) |
| Header | Optional **Image** (the GEN-RE "How to Enter Real Estate" card). If you add one, put its public link in `invite.headerImage`. |
| Footer | `Reply STOP to opt out` |
| Buttons | **Quick reply** ×2, in this order: `Start`, `I'm under 18` |

Body:
```
Hi {{1}}, thanks for coming to GEN-RE.

Tell us what you're looking for and we'll connect you with the right team. It takes about a minute.

We save your name, number and answers only to respond to you, and delete them on request. Privacy: shivalikgroup.com/privacy-policy

You must be 18 or older to continue.
```

**Cost:** "Tell us what you're looking for" invites people into the conversation, so Meta will most likely classify this template as
**Marketing** (about ₹0.86 per person) rather than Utility (about ₹0.12). Meta decides at approval.
The free QR/link route avoids this cost completely.

### Event reminder template (for "We'll remind you a day before")

People usually register days before an event, so their free 24-hour window has closed by reminder time.
The bot then sends this template about 24 hours before the event. Submit it together with the welcome template.

| Field | Value |
|---|---|
| Name | `genre_event_reminder` (must match `eventReminder.templateName` in `src/content.js`) |
| Category | **Utility** (it's about something they signed up for) |
| Language | English (`en`) |
| Footer | `Reply STOP to opt out` |
| Buttons | None |

Body (the same event card the bot shows when people register):
```
Hi {{1}}, a reminder that you're registered for:

*{{2}}*
{{3}}
{{4}}

See you there!
```
Sample values for Meta's review: `Riya`, `R Writers & Content Creators Meet`, `Tue 8 Dec, 11 AM`, `SIRE, Ambli`.

**Cost:** about ₹0.12 per reminder (Utility). If someone messaged within the last 24 hours, the reminder is free.
Each event in `EVENTS` needs an `at:` start time (`'2026-12-08T11:00'`, India time) for this to work.

## 3. Google Sheet and Drive (15 min)

1. Create the Google Sheet. If you'll send invites, add a tab **Contacts** with **name** and **phone** columns
   (other columns are kept as they are). Copy the Sheet ID from the URL → `SHEET_ID`.
2. **Service account**: console.cloud.google.com → new project → enable **Google Sheets API** and **Google Drive API** →
   IAM & Admin → Service accounts → Create → Keys → Add key → JSON.
   **Share the Sheet with its `client_email` as Editor.**
   Turn the key into one line for Render:
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\your-key-file.json")) | Set-Clipboard
   ```
   → `GOOGLE_SERVICE_ACCOUNT_JSON`
3. **CVs and company profiles**: create a folder inside a **Shared drive** (Google Workspace). Add the service account's
   email to the Shared drive as **Content manager**, and copy the folder ID from its URL → `DRIVE_FOLDER_ID`.
   (Service accounts can't store files in a normal "My Drive" folder.) Without this, the sheet stores a WhatsApp media id instead.
   The file can then be downloaded from `/admin/media/<id>` only for a limited time.
4. Copy `.env.example` to `.env`, fill it in, then run:
   ```powershell
   npm run setup-sheet
   ```
   This creates **Contacts, Requests, Responses, Inbox, Summary** and one **Requests - <type>** tab per path.

## 4. Check `src/content.js` (10 min)

All wording and lists from the prototype are here. Fill in or update:
- `links.welcomeImage`: public JPG/PNG link for the welcome card.
- `links.brochurePdf`: public PDF link sent on "Send details".
- `links.eventsPage`: the link on the under-18 "See events" button.
- `EVENTS` (max 4 upcoming) and `SLOTS`: these are the prototype's sample dates.

Run `npm test` afterwards. It fails with a clear message if a title is too long for WhatsApp or a list has more than 10 rows.

## 5. Deploy to Render (free) (20 min)

1. Push this folder to a **private** GitHub repo (`.env` and key files are git-ignored):
   ```powershell
   git init; git add .; git commit -m "GEN-RE WhatsApp bot"
   ```
   Then run the `git remote add …` and `git push` lines GitHub shows for a new empty repo.
2. render.com → **New → Blueprint** → connect the repo. `render.yaml` sets up a free Node web service (Singapore region)
   and asks for each secret. Paste them from your `.env`. Leave `DRIVE_FOLDER_ID` empty if you have no Shared drive yet.
3. Check that the logs show `Loaded N contacts` and `Listening`, and that `https://<app>.onrender.com/health` responds.
4. **Keep-alive:** the free plan sleeps after 15 minutes without traffic. Add a free job at **cron-job.org** that opens `/health`
   **every 10 minutes**. This also keeps the 2-hour reminders and team replies running.

## 5b. Or host free on Oracle Cloud (Always Free)

1. cloud.oracle.com → sign up (card for verification only, home region **India West (Mumbai)** or **Hyderabad**).
2. **Compute → Instances → Create**: image **Oracle Linux 9** or **Ubuntu** (user `opc` or `ubuntu`), shape **VM.Standard.E2.1.Micro** or **Ampere A1 (1 OCPU, 6 GB)**
   (both Always Free). Upload your SSH public key. Note the **public IP**.
3. **Networking → the instance's VCN → Default Security List → Add ingress rules**: source `0.0.0.0/0`, TCP ports **80** and **443**.
4. From this folder:
   ```powershell
   scp -i $HOME\.ssh\oracle.key .env opc@PUBLIC_IP:~/bot.env
   ```
   ```powershell
   ssh -i $HOME\.ssh\oracle.key opc@PUBLIC_IP "curl -fsSL https://raw.githubusercontent.com/DakshDAVE77/whatsapp_bot/main/deploy/oracle-setup.sh | bash"
   ```
   It installs Node 22 and Caddy, starts the bot as a service and prints the webhook URL
   (`https://PUBLIC-IP-WITH-DASHES.sslip.io/webhook`, free HTTPS). Run the `ssh` line again after every `git push` to update.
5. Logs: `ssh ... "journalctl -u genre-bot -f"`. No keep-alive needed: the VM never sleeps.

## 6. Connect the webhook (5 min)

developers.facebook.com → your app → **WhatsApp → Configuration → Webhook → Edit**:
- Callback URL: `https://<app>.onrender.com/webhook`
- Verify token: your `VERIFY_TOKEN`

Then click **Verify and save**, and **subscribe** to the `messages` field.

## 7. Test, then go live

1. Message the number from your phone: `Hi, I'm at GEN-RE`. Go through a path or two.
   Try MENU, BACK, STATUS, HELP and STOP, and send a PDF at the CV step. Check the sheet.
2. Print the QR code (any free QR generator, using the `wa.me` link above).
3. **Optional, paid:** invite people on the Contacts tab. Set `BOT_URL` and `ADMIN_TOKEN` in your local `.env` first.

   Dry run, showing who would get the invite:
   ```powershell
   npm run admin -- send
   ```
   Send to your own number first:
   ```powershell
   npm run admin -- send --phones 91XXXXXXXXXX --confirm
   ```
   Send to everyone not yet invited and not already chatting:
   ```powershell
   npm run admin -- send --confirm
   ```

---

## For the team: working from the sheet

| Tab | What it is | What you do |
|---|---|---|
| **Requests** | One row per submission: ref, type, team, summary, all answers, CV link, location | Update **status** (e.g. `Under review`), **assigned_to**, **notes**. People see the status when they type STATUS or come back. |
| **Requests - Internship** etc. | Filtered views of Requests, newest first | Read-only views. Edit on the Requests tab instead. |
| **Inbox** | Messages from people who typed HELP or chose "Talk to a person" | Type in the **reply** column. The bot sends it within about a minute and fills in `reply_status`. Type `/done` to hand the chat back to the bot. |
| **Contacts** | Everyone who has messaged, plus your invite list | Clear the `handover` cell to release a chat, or clear `under18` to unblock someone who tapped it by mistake. |
| **Responses** | Every answer with a timestamp | Audit log. |
| **Summary** | Live counts by type, status and team | Read-only. |

**WhatsApp's 24-hour rule:** replies can only be sent within 24 hours of the person's last message. If it's later than that,
`reply_status` says **NOT SENT**. Call them instead, or wait until they message again.

## Things that differ slightly from the prototype (WhatsApp limits)

- Old buttons stay tappable in real WhatsApp. If someone taps an answer to an earlier question, the bot asks the current question again.
- Typed answers work too: `2`, `job`, `send later`. Two unclear replies in a row offer "Talk to a person".
- If someone sends an image at a CV step, the bot asks for a PDF document instead.
- Requests from earlier chats show their real status from the sheet. In the prototype, these statuses were simulated.
