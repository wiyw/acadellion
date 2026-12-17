/**
 * Acadellion leaderboard - Google Apps Script backend
 * ------------------------------------------------
 * Setup (see README.md for screenshots-in-words):
 *   1. Create a Google Sheet.
 *   2. Extensions > Apps Script, paste this file in, and save.
 *   3. Deploy > New deployment > Web app
 *        Execute as: Me
 *        Who has access: Anyone
 *   4. Copy the Web App URL into APPS_SCRIPT_URL in app.js.
 *
 * The script uses a tab named "Scores" with the columns
 *   Timestamp | Name | Subject | Score
 * and creates it (with headers) on first use.
 */

var SHEET_NAME = "Scores";
var HEADERS = ["Timestamp", "Name", "Subject", "Score"];
var MAX_NAME_LENGTH = 40;
var MAX_SUBJECT_LENGTH = 60;

/**
 * POST { name, subject, score } -> appends a row.
 * The browser sends the body as text/plain (no custom Content-Type),
 * which keeps the request "simple" and avoids a CORS preflight.
 */
function doPost(e) {
  try {
    var body = e && e.postData && e.postData.contents;
    if (!body) throw new Error("Empty request body.");

    var data;
    try {
      data = JSON.parse(body);
    } catch (parseError) {
      throw new Error("The request body was not valid JSON.");
    }

    var name = String((data && data.name) || "").trim().slice(0, MAX_NAME_LENGTH);
    var subject = String((data && data.subject) || "").trim().slice(0, MAX_SUBJECT_LENGTH);
    var score = Number(data && data.score);

    if (!name) throw new Error("A display name is required.");
    if (!subject) throw new Error("A subject is required.");
    if (!isFinite(score) || score < 0 || score > 100000) {
      throw new Error("Score must be a non-negative number.");
    }

    getScoresSheet().appendRow([new Date(), name, subject, Math.round(score)]);
    return jsonResponse({ ok: true });
  } catch (error) {
    return jsonResponse({ ok: false, error: String((error && error.message) || error) });
  }
}

/**
 * GET -> { ok: true, scores: [{ timestamp, name, subject, score }] }
 * Optional ?subject=Science filters on the server; the app also
 * filters client-side so either approach works.
 */
function doGet(e) {
  try {
    var sheet = getScoresSheet();
    var values = sheet.getDataRange().getValues();
    var rows = [];

    for (var i = 1; i < values.length; i++) {
      var row = values[i];
      var name = String(row[1] || "").trim();
      if (!name) continue;
      rows.push({
        timestamp: row[0] instanceof Date ? row[0].toISOString() : String(row[0] || ""),
        name: name,
        subject: String(row[2] || "").trim(),
        score: Number(row[3]) || 0
      });
    }

    var filter = e && e.parameter && e.parameter.subject;
    if (filter) {
      rows = rows.filter(function (row) { return row.subject === filter; });
    }

    return jsonResponse({ ok: true, scores: rows });
  } catch (error) {
    return jsonResponse({ ok: false, error: String((error && error.message) || error), scores: [] });
  }
}

function getScoresSheet() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error("This script must be bound to a Google Sheet (Extensions > Apps Script).");
  }
  var sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
