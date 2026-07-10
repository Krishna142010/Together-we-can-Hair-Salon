/**
 * Together We Can Hair Salon — Booking Backend
 * ------------------------------------------------
 * Paste this whole file into the Apps Script editor of a Google Sheet,
 * then deploy it as a Web App. See SETUP steps at the bottom of this file.
 *
 * Features:
 *  - Logs every booking to a Sheet with a sequential Booking # and a
 *    Status dropdown (Upcoming / Completed / Did Not Come)
 *  - Emails the salon owner + the customer on every new booking
 *  - Honeypot spam protection (rejects bot submissions silently)
 *  - Double-booking check: doGet(?action=slotCount) reports how many
 *    other Upcoming bookings already exist for a given date + time
 *  - 24-hour reminder emails via a time-driven trigger (sendReminders)
 */

const SHEET_NAME    = 'Bookings';
const SALON_NAME     = 'Together We Can Hair Salon';
const SALON_PHONE    = '617-298-2427';
const SALON_ADDRESS  = '1194 Blue Hill Ave, Mattapan, Boston, MA 02126';

// Column order in the sheet. If you change this, update the numeric
// indices used throughout this file (row[0], row[1], etc.) to match.
const HEADERS = [
  'Booking #', 'Status', 'Name', 'Phone', 'Email',
  'Service', 'Preferred Date', 'Preferred Time', 'Submitted At', 'Reminder Sent'
];
const COL = {
  BOOKING_NUM: 0, STATUS: 1, NAME: 2, PHONE: 3, EMAIL: 4,
  SERVICE: 5, DATE: 6, TIME: 7, SUBMITTED_AT: 8, REMINDER_SENT: 9,
};
const STATUS_OPTIONS = ['Upcoming', 'Completed', 'Did Not Come'];

/* ---------------------------------------------------------------------- */
/* Config — read from Script Properties, never hardcoded in source        */
/* ---------------------------------------------------------------------- */
function getConfig_() {
  const props = PropertiesService.getScriptProperties();
  const ownerEmail = props.getProperty('OWNER_EMAIL');
  if (!ownerEmail) {
    throw new Error(
      'OWNER_EMAIL is not set. Go to Project Settings (gear icon) > Script Properties ' +
      'and add a property named OWNER_EMAIL with the salon\'s inbox as the value. ' +
      'See .env.example in the repo for the full list of properties.'
    );
  }
  return { ownerEmail: ownerEmail };
}

/* ---------------------------------------------------------------------- */
/* Sheet helper                                                           */
/* ---------------------------------------------------------------------- */
function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length)
      .setFontWeight('bold')
      .setBackground('#221E1B')
      .setFontColor('#F8F1E1');
    sheet.setFrozenRows(1);
    sheet.autoResizeColumns(1, HEADERS.length);

    // Pre-apply the Status dropdown to the next 500 rows so it's ready in advance.
    const rule = SpreadsheetApp.newDataValidation().requireValueInList(STATUS_OPTIONS, true).build();
    sheet.getRange(2, COL.STATUS + 1, 500, 1).setDataValidation(rule);
  }
  return sheet;
}

function formatDate_(value) {
  const tz = Session.getScriptTimeZone();
  return value instanceof Date ? Utilities.formatDate(value, tz, 'yyyy-MM-dd') : String(value);
}

/* ---------------------------------------------------------------------- */
/* POST — a new booking comes in from the website                        */
/* ---------------------------------------------------------------------- */
function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);

    // --- Honeypot spam check ---
    // The website field is invisible to real visitors and should always
    // arrive empty. If it's filled in, a bot filled it in. Pretend success
    // so the bot has no signal to adapt to, but do nothing further.
    if (data.website) {
      return ContentService
        .createTextOutput(JSON.stringify({ ok: true, bookingNumber: 0 }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const config = getConfig_();
    const sheet = getSheet_();

    // Booking number = how many bookings exist so far (header row doesn't count).
    const bookingNumber = sheet.getLastRow();

    sheet.appendRow([
      bookingNumber,
      'Upcoming',
      data.name || '',
      data.phone || '',
      data.email || '',
      data.service || '',
      data.date || '',
      data.time || '',
      new Date(),
      'No'
    ]);

    notifyOwner_(config.ownerEmail, bookingNumber, data);
    notifyCustomer_(bookingNumber, data);

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, bookingNumber: bookingNumber }))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/* ---------------------------------------------------------------------- */
/* GET — the website asks either:                                        */
/*   ?action=slotCount&date=YYYY-MM-DD&time=...  (double-booking check)  */
/*   (no params) -> today's completed/upcoming counts for the queue badge */
/* ---------------------------------------------------------------------- */
function doGet(e) {
  const params = (e && e.parameter) ? e.parameter : {};

  if (params.action === 'slotCount') {
    return handleSlotCount_(params.date || '', params.time || '');
  }
  return handleQueueStatus_();
}

function handleSlotCount_(date, time) {
  const sheet = getSheet_();
  const rows = sheet.getDataRange().getValues().slice(1);

  let count = 0;
  rows.forEach(r => {
    const rowDate = formatDate_(r[COL.DATE]);
    if (rowDate === date && r[COL.TIME] === time && r[COL.STATUS] === 'Upcoming') {
      count++;
    }
  });

  return ContentService
    .createTextOutput(JSON.stringify({ count: count }))
    .setMimeType(ContentService.MimeType.JSON);
}

function handleQueueStatus_() {
  const sheet = getSheet_();
  const rows = sheet.getDataRange().getValues().slice(1);
  const today = formatDate_(new Date());

  let completedToday = 0;
  let upcomingToday = 0;

  rows.forEach(r => {
    const rowDate = formatDate_(r[COL.DATE]);
    if (rowDate === today) {
      if (r[COL.STATUS] === 'Completed') completedToday++;
      if (r[COL.STATUS] === 'Upcoming') upcomingToday++;
    }
  });

  return ContentService
    .createTextOutput(JSON.stringify({ completedToday: completedToday, upcomingToday: upcomingToday }))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ---------------------------------------------------------------------- */
/* 24-hour reminder emails                                                */
/* Run createDailyReminderTrigger() ONCE from the editor to schedule this */
/* to run automatically every day. See SETUP notes at the bottom.        */
/* ---------------------------------------------------------------------- */
function sendReminders() {
  const sheet = getSheet_();
  const values = sheet.getDataRange().getValues();
  const tz = Session.getScriptTimeZone();
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = Utilities.formatDate(tomorrow, tz, 'yyyy-MM-dd');

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const status = row[COL.STATUS];
    const email = row[COL.EMAIL];
    const rowDate = formatDate_(row[COL.DATE]);
    const reminderSent = row[COL.REMINDER_SENT];

    if (status === 'Upcoming' && rowDate === tomorrowStr && reminderSent !== 'Yes' && email) {
      sendReminderEmail_(row);
      sheet.getRange(i + 1, COL.REMINDER_SENT + 1).setValue('Yes');
    }
  }
}

function sendReminderEmail_(row) {
  const bookingNumber = row[COL.BOOKING_NUM];
  const name = row[COL.NAME];
  const email = row[COL.EMAIL];
  const service = row[COL.SERVICE];
  const date = row[COL.DATE];
  const time = row[COL.TIME];

  const subject = `Reminder: your appointment tomorrow at ${SALON_NAME}`;
  const body =
`Hi ${name},

Just a friendly reminder — you're booked in tomorrow!

Booking #: ${bookingNumber}
Service: ${service}
Date: ${date}
Time: ${time}

${SALON_NAME}
${SALON_ADDRESS}
${SALON_PHONE}

Need to reschedule? Call or text us at ${SALON_PHONE}.`;

  MailApp.sendEmail(email, subject, body);
}

/**
 * Run this function ONCE from the Apps Script editor (select it from the
 * function dropdown at the top, then click Run) to schedule sendReminders()
 * to run automatically every day at 9 AM. Safe to run again later —
 * it clears any existing reminder trigger first so you never get duplicates.
 */
function createDailyReminderTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'sendReminders') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendReminders')
    .timeBased()
    .everyDays(1)
    .atHour(9)
    .create();
}

/* ---------------------------------------------------------------------- */
/* Emails                                                                  */
/* ---------------------------------------------------------------------- */
function notifyOwner_(ownerEmail, bookingNumber, data) {
  const subject = `New Booking #${bookingNumber} — ${data.name}`;
  const body =
`New appointment request for ${SALON_NAME}

Booking #: ${bookingNumber}
Name: ${data.name}
Phone: ${data.phone}
Email: ${data.email}
Service: ${data.service}
Preferred Date: ${data.date}
Preferred Time: ${data.time}

Open the Bookings sheet and update the Status column (Upcoming / Completed / Did Not Come)
once you've confirmed or serviced this client.`;

  MailApp.sendEmail(ownerEmail, subject, body);
}

function notifyCustomer_(bookingNumber, data) {
  if (!data.email) return;

  const subject = `You're booking #${bookingNumber} at ${SALON_NAME}`;
  const body =
`Hi ${data.name},

Thanks for requesting an appointment at ${SALON_NAME}!

Your booking number is #${bookingNumber}.
Service: ${data.service}
Preferred date: ${data.date}
Preferred time: ${data.time}

We'll text you at ${data.phone} shortly to confirm your exact time.

— ${SALON_NAME}
${SALON_ADDRESS}
${SALON_PHONE}`;

  MailApp.sendEmail(data.email, subject, body);
}

/**
 * ============================== SETUP ==================================
 * 1. Go to https://sheets.google.com and create a new blank spreadsheet.
 *    Name it something like "Together We Can — Bookings".
 *
 * 2. In that sheet: Extensions > Apps Script. Delete any starter code,
 *    then paste this entire file in. Save (the disk icon).
 *
 * 3. Set the OWNER_EMAIL property (this keeps the real email address out
 *    of the source code, so it's safe to commit this file to a public repo):
 *      - Click the gear icon (Project Settings) in the left sidebar.
 *      - Scroll to "Script Properties" > Add script property.
 *      - Property: OWNER_EMAIL
 *      - Value: the salon's real inbox, e.g. together-we-can@example.com
 *      - Click Save script properties.
 *    (See .env.example in the repo for the full list of properties used.)
 *
 * 4. Click Deploy > New deployment.
 *      - Click the gear icon next to "Select type" and choose "Web app".
 *      - Description: "Booking backend"
 *      - Execute as: Me
 *      - Who has access: Anyone
 *    Click Deploy, and authorize the permissions Google asks for
 *    (it will warn "Google hasn't verified this app" — click
 *    Advanced > Go to [project name] (unsafe) — this is expected for
 *    your own script and is safe).
 *
 * 5. Copy the "Web app URL" it gives you. It looks like:
 *    https://script.google.com/macros/s/AKfycb.../exec
 *
 * 6. Paste that URL into index.html, inside the CONFIG block near the
 *    top of the <script> at the bottom of the file:
 *        const CONFIG = { SHEET_ENDPOINT: 'PASTE_YOUR_URL_HERE' };
 *
 * 7. Turn on 24-hour reminders (one-time setup):
 *      - In the Apps Script editor, use the function dropdown at the top
 *        (next to the Run/Debug buttons) and select createDailyReminderTrigger.
 *      - Click Run. Authorize if prompted.
 *      - This schedules sendReminders() to run automatically every day at
 *        9 AM, emailing anyone whose appointment is "Upcoming" and
 *        happening tomorrow. You can check Triggers (clock icon in the
 *        left sidebar) to confirm it was created.
 *
 * 8. Open the website and submit a test booking. Check that:
 *      - A row appeared in the "Bookings" tab of your sheet
 *      - You received an email
 *      - The status cell shows a dropdown with Upcoming / Completed / Did Not Come
 *      - Submitting a second booking for the exact same date + time shows
 *        the double-booking warning on the site's review step
 *
 * Note: every time you change this script, you must create a NEW deployment
 * (Deploy > Manage deployments > Edit > New version) for the changes to go live.
 * ========================================================================
 */
