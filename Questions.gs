/**
 * Acadellion question bank - Google Apps Script backend
 * ------------------------------------------------
 * Serve every question from a Google Sheet, one row per accepted answer.
 *
 * Sheet setup:
 *   Tab "Questions" with the columns
 *     Section | Subsection | Prompt | Answer | Aliases | Tier
 *   - Section is the Acadec subject (Art, Economics, ...); Subsection is the
 *     part of the Power Guide (Art Fundamentals, ...). Both are optional to
 *     fill for a general question - use any label you like.
 *   - Rows with the same Section, Subsection and Prompt belong to the same prompt.
 *   - Rows with no Prompt and no Answer are ignored, so a template with the
 *     sections pre-filled can be imported as-is.
 *   - Aliases are other accepted forms, separated with | or ;
 *     (for example: Washington | George Washington).
 *   - Tier is one of, rarest first:
 *       One in an Acadellion, Deep Cut, Rare, Schooler, Too Clever, Plankton
 *     (the ids one-in-an-acadellion, deep-cut, ... work too).
 *
 * Deploy (see README.md):
 *   Extensions > Apps Script, paste this file in, then
 *   Deploy > New deployment > Web app
 *     Execute as: Me
 *     Who has access: Anyone
 *   Copy the Web App URL into QUESTIONS_SHEET_URL in app.js.
 */

var SHEET_NAME = "Questions";
var HEADERS = ["Section", "Subsection", "Prompt", "Answer", "Aliases", "Tier"];

var TIER_IDS = {
  "one in an acadellion": "one-in-an-acadellion",
  "one-in-an-acadellion": "one-in-an-acadellion",
  "acadellion": "one-in-an-acadellion",
  "deep cut": "deep-cut",
  "deep-cut": "deep-cut",
  "rare": "rare",
  "schooler": "schooler",
  "too clever": "too-clever",
  "too-clever": "too-clever",
  "plankton": "plankton"
};

function doGet(e) {
  try {
    var rows = readQuestionRows();
    var subjects = [];
    var subjectIndex = {};
    var promptIndex = {};

    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var subjectKey = row.section.toLowerCase() + "||" + row.subsection.toLowerCase();
      if (!(subjectKey in subjectIndex)) {
        subjectIndex[subjectKey] = subjects.length;
        subjects.push({
          id: slug(row.section) + "-" + slug(row.subsection),
          name: row.subsection,
          section: row.section,
          prompts: []
        });
      }
      var subject = subjects[subjectIndex[subjectKey]];

      var promptKey = subjectKey + "||" + row.prompt.toLowerCase();
      if (!(promptKey in promptIndex)) {
        promptIndex[promptKey] = subject.prompts.length;
        subject.prompts.push({ prompt: row.prompt, answers: [] });
      }
      subject.prompts[promptIndex[promptKey]].answers.push({
        text: row.answer,
        aliases: row.aliases,
        tier: row.tier
      });
    }

    return jsonResponse({ ok: true, subjects: subjects });
  } catch (error) {
    return jsonResponse({ ok: false, error: String((error && error.message) || error), subjects: [] });
  }
}

function readQuestionRows() {
  var sheet = getQuestionsSheet();
  var values = sheet.getDataRange().getValues();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var line = i + 1;
    var section = String(values[i][0] || "").trim();
    var subsection = String(values[i][1] || "").trim();
    var prompt = String(values[i][2] || "").trim();
    var answer = String(values[i][3] || "").trim();
    if (!prompt && !answer) continue;
    if (!section || !prompt || !answer) {
      throw new Error("Row " + line + " needs a Section, a Prompt and an Answer.");
    }
    var aliases = String(values[i][4] || "")
      .split(/[|;]/)
      .map(function (alias) { return alias.trim(); })
      .filter(function (alias) { return alias.length > 0; });
    rows.push({
      section: section,
      subsection: subsection || "General",
      prompt: prompt,
      answer: answer,
      aliases: aliases,
      tier: normalizeTier(String(values[i][5] || ""), line)
    });
  }
  return rows;
}

function normalizeTier(raw, line) {
  var key = raw.toLowerCase().replace(/\s+/g, " ").trim();
  if (!key) throw new Error("Row " + line + " needs a Tier.");
  var tier = TIER_IDS[key];
  if (!tier) {
    throw new Error(
      'Row ' + line + ': unknown tier "' + raw + '". Use One in an Acadellion, Deep Cut, Rare, Schooler, Too Clever or Plankton.'
    );
  }
  return tier;
}

function slug(name) {
  var id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return id || "subject";
}

function getQuestionsSheet() {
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
