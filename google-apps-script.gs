// =====================================================
// GOOGLE APPS SCRIPT — Pega este código en Apps Script
// =====================================================
// 1. Crea un Google Sheet nuevo
// 2. Ve a Extensiones → Apps Script
// 3. Borra todo y pega este código
// 4. Deploy → New deployment → Web App
//    - Execute as: Me
//    - Who has access: Anyone
// 5. Copia la URL y pégala en la app
// =====================================================

const SHEET_ID = SpreadsheetApp.getActiveSpreadsheet().getId();

function doGet(e) {
  const action = e.parameter.action;
  let result = { status: 'ok' };

  switch (action) {
    case 'ping':
      result = { status: 'ok', message: 'Connected to Control de Viajes' };
      break;
    case 'getWorkers':
      result = { status: 'ok', data: getWorkers() };
      break;
    case 'getTrips':
      result = { status: 'ok', data: getTrips() };
      break;
    default:
      result = { status: 'error', message: 'Unknown action' };
  }

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'error', message: 'Invalid JSON' }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  let result = { status: 'ok' };

  switch (body.action) {
    case 'addWorker':
      addWorker(body);
      break;
    case 'deleteWorker':
      deleteWorker(body.workerId);
      break;
    case 'addTrip':
      addTrip(body);
      break;
    case 'deleteTrip':
      deleteTrip(body);
      break;
    default:
      result = { status: 'error', message: 'Unknown action' };
  }

  return ContentService
    .createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

// ---- Helpers ----

function getOrCreateSheet(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#111111')
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// ---- Workers ----

function getWorkers() {
  const sheet = getOrCreateSheet('Trabajadores', ['workerId', 'name', 'password', 'createdAt']);
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  return data.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => obj[h] = row[i]);
    return obj;
  });
}

function addWorker(w) {
  const sheet = getOrCreateSheet('Trabajadores', ['workerId', 'name', 'password', 'createdAt']);
  // Check if worker already exists
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === w.workerId) return; // Already exists
  }
  sheet.appendRow([w.workerId, w.name, w.password, new Date().toISOString()]);
}

function deleteWorker(workerId) {
  const sheet = getOrCreateSheet('Trabajadores', ['workerId', 'name', 'password', 'createdAt']);
  const data = sheet.getDataRange().getValues();
  for (let i = data.length - 1; i >= 1; i--) {
    if (data[i][0] === workerId) {
      sheet.deleteRow(i + 1);
    }
  }
}

// ---- Trips ----

function getTrips() {
  const sheet = getOrCreateSheet('Viajes', ['workerId', 'workerName', 'date', 'service', 'price', 'origin', 'destination', 'notes', 'createdAt']);
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  return data.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => obj[h] = row[i]);
    return obj;
  });
}

function addTrip(t) {
  const sheet = getOrCreateSheet('Viajes', ['workerId', 'workerName', 'date', 'service', 'price', 'origin', 'destination', 'notes', 'createdAt']);
  // Check for duplicate (same worker + date + price)
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === t.workerId && String(data[i][2]) === String(t.date) && Number(data[i][4]) === Number(t.price)) {
      return; // Duplicate
    }
  }
  sheet.appendRow([t.workerId, t.workerName, t.date, t.service, t.price, t.origin || '', t.destination || '', t.notes || '', new Date().toISOString()]);
}

function deleteTrip(t) {
  const sheet = getOrCreateSheet('Viajes', ['workerId', 'workerName', 'date', 'service', 'price', 'origin', 'destination', 'notes', 'createdAt']);
  const data = sheet.getDataRange().getValues();
  for (let i = data.length - 1; i >= 1; i--) {
    if (data[i][0] === t.workerId && String(data[i][2]) === String(t.date) && Number(data[i][4]) === Number(t.price)) {
      sheet.deleteRow(i + 1);
      return;
    }
  }
}
