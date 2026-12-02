// ============================================================================
// MON KINÉ+ — BACKEND GOOGLE APPS SCRIPT (API REST JSON)
// ============================================================================

// ⚠️ Définissez ici le mot de passe maître pour l'accès Kiné
const KINE_PIN = "9999"; 

function doGet(e) {
  return ContentService.createTextOutput(
    JSON.stringify({ status: "ok", message: "API Mon Kiné+ active" })
  ).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents);
    const action = payload.action;
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === "login") {
      return handleLogin(ss, payload);
    }
    if (action === "toggleExercise") {
      return handleToggleExercise(ss, payload);
    }
    if (action === "updateAppointment") {
      return handleUpdateAppointment(ss, payload);
    }
    if (action === "addPatient") {
      return handleAddPatient(ss, payload);
    }
    if (action === "addExercise") {
      return handleAddExercise(ss, payload);
    }

    return jsonResponse({ success: false, error: "Action inconnue" });
  } catch (err) {
    return jsonResponse({ success: false, error: err.toString() });
  }
}

// --- 1. AUTHENTIFICATION & CHARGEMENT ISOLÉ ---
function handleLogin(ss, payload) {
  const role = payload.role; // "patient" ou "kine"
  const id = String(payload.id || "").trim().toUpperCase();
  const pin = String(payload.pin || "").trim();

  // Connexion Kiné
  if (role === "kine") {
    if (pin !== KINE_PIN) {
      return jsonResponse({ success: false, error: "Code PIN Kiné incorrect." });
    }
    const patients = getSheetData(ss.getSheetByName("Patients"));
    const rdvs = getSheetData(ss.getSheetByName("Rendez-vous"));
    return jsonResponse({
      success: true,
      role: "kine",
      patients: patients,
      appointments: rdvs
    });
  }

  // Connexion Patient (Accès strictement limité à sa propre fiche)
  const patientsSheet = ss.getSheetByName("Patients");
  const patients = getSheetData(patientsSheet);
  const patient = patients.find(p =>
    (String(p.ID_Patient).trim().toUpperCase() === id ||
     String(p.Email).trim().toLowerCase() === id.toLowerCase()) &&
    String(p.Code_PIN).trim() === pin &&
    String(p.Statut).trim().toLowerCase() === "actif"
  );

  if (!patient) {
    return jsonResponse({
      success: false,
      error: "Identifiant ou code PIN invalide (ou dossier inactif)."
    });
  }

  // Lecture uniquement de l'onglet personnel du patient
  const tabName = patient.Onglet_Fiche || patient.ID_Patient;
  const patientSheet = ss.getSheetByName(tabName);
  if (!patientSheet) {
    return jsonResponse({
      success: false,
      error: "Fiche d'exercices introuvable pour ce patient."
    });
  }

  const exercises = getSheetData(patientSheet);

  // Filtrage des rendez-vous appartenant uniquement à ce patient
  const allRdvs = getSheetData(ss.getSheetByName("Rendez-vous"));
  const myRdvs = allRdvs.filter(
    r => String(r.ID_Patient).trim().toUpperCase() === String(patient.ID_Patient).trim().toUpperCase()
  );

  // Ne jamais renvoyer le Code_PIN au navigateur
  delete patient.Code_PIN;

  return jsonResponse({
    success: true,
    role: "patient",
    patient: patient,
    exercises: exercises,
    appointments: myRdvs
  });
}

// --- 2. VALIDATION D'UN EXERCICE PAR LE PATIENT ---
function handleToggleExercise(ss, payload) {
  const patientId = String(payload.patientId || "").trim().toUpperCase();
  const pin = String(payload.pin || "").trim();
  const exerciseId = String(payload.exerciseId || "").trim();
  const done = Boolean(payload.done);

  // Vérification de sécurité avant écriture
  const patientsSheet = ss.getSheetByName("Patients");
  const patients = getSheetData(patientsSheet);
  const patientIdx = patients.findIndex(
    p => String(p.ID_Patient).trim().toUpperCase() === patientId && String(p.Code_PIN).trim() === pin
  );
  if (patientIdx === -1) {
    return jsonResponse({ success: false, error: "Non autorisé." });
  }

  const patient = patients[patientIdx];
  const tabName = patient.Onglet_Fiche || patient.ID_Patient;
  const sheet = ss.getSheetByName(tabName);
  const data = sheet.getDataRange().getValues();
  const headers = data[0];

  const colId = headers.indexOf("ID_Exercice");
  const colDone = headers.indexOf("Fait_Aujourdhui");
  const colDate = headers.indexOf("Date_Derniere_Validation");

  let doneCount = 0;
  let totalCount = data.length - 1;

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][colId]).trim() === exerciseId) {
      data[i][colDone] = done ? "OUI" : "NON";
      if (done) {
        data[i][colDate] = Utilities.formatDate(new Date(), "Europe/Brussels", "dd/MM/yyyy HH:mm");
      }
      sheet.getRange(i + 1, colDone + 1).setValue(data[i][colDone]);
      if (done && colDate !== -1) {
        sheet.getRange(i + 1, colDate + 1).setValue(data[i][colDate]);
      }
    }
    if (String(data[i][colDone]).trim().toUpperCase() === "OUI") {
      doneCount++;
    }
  }

  // Mise à jour automatique du % de progression dans l'onglet Patients
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
  const patHeaders = patientsSheet.getRange(1, 1, 1, patientsSheet.getLastColumn()).getValues()[0];
  const colPct = patHeaders.indexOf("Progression_Pct");
  if (colPct !== -1) {
    patientsSheet.getRange(patientIdx + 2, colPct + 1).setValue(pct / 100);
  }

  return jsonResponse({ success: true, progress: pct });
}

// --- 3. AJOUT / MODIFICATION DE RENDEZ-VOUS ---
function handleUpdateAppointment(ss, payload) {
  const sheet = ss.getSheetByName("Rendez-vous");
  const newId = "RDV-" + Math.floor(1000 + Math.random() * 9000);
  sheet.appendRow([
    newId,
    payload.patientId,
    payload.patientName,
    payload.date,
    payload.time,
    payload.motif || "Séance de suivi",
    "En attente",
    payload.notes || ""
  ]);
  return jsonResponse({ success: true, id: newId });
}

// --- 4. CRÉATION D'UN NOUVEAU PATIENT + SON ONGLET DÉDIÉ (ESPACE KINÉ) ---
function handleAddPatient(ss, payload) {
  if (String(payload.kinePin).trim() !== KINE_PIN) {
    return jsonResponse({ success: false, error: "Accès refusé." });
  }

  const patientsSheet = ss.getSheetByName("Patients");
  const nextNum = patientsSheet.getLastRow();
  const patientId = "PAT-" + String(nextNum).padStart(3, "0");
  const pin = String(Math.floor(1000 + Math.random() * 9000));

  patientsSheet.appendRow([
    patientId,
    payload.name,
    payload.email || "",
    pin,
    patientId,
    payload.program || "Programme personnalisé",
    0,
    "Actif"
  ]);

  // Création automatique de l'onglet personnel du patient
  const newSheet = ss.insertSheet(patientId);
  const headers = [
    "ID_Exercice", "Exercice", "Series_Reps", "Repos",
    "Message_Consigne", "Video_URL", "Fait_Aujourdhui", "Date_Derniere_Validation"
  ];
  newSheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  newSheet.setFrozenRows(1);

  return jsonResponse({ success: true, patientId: patientId, pin: pin });
}

// --- 5. AJOUT D'UN EXERCICE SUR LA FICHE D'UN PATIENT (ESPACE KINÉ) ---
function handleAddExercise(ss, payload) {
  if (String(payload.kinePin).trim() !== KINE_PIN) {
    return jsonResponse({ success: false, error: "Accès refusé." });
  }

  const targetSheet = ss.getSheetByName(payload.patientId);
  if (!targetSheet) {
    return jsonResponse({ success: false, error: "Onglet patient introuvable." });
  }

  const exId = "EX-" + String(targetSheet.getLastRow()).padStart(2, "0");
  targetSheet.appendRow([
    exId,
    payload.name,
    payload.seriesReps,
    payload.repos || "30 sec",
    payload.message || "",
    payload.videoUrl || "",
    "NON",
    ""
  ]);

  return jsonResponse({ success: true, exerciseId: exId });
}

// --- UTILITAIRES ---
function getSheetData(sheet) {
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0];
  return values.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => {
      let val = row[i];
      if (val instanceof Date) {
        // Formate proprement les dates et heures issues de Google Sheets
        if (val.getFullYear() === 1899) {
          val = Utilities.formatDate(val, "Europe/Brussels", "HH:mm");
        } else {
          val = Utilities.formatDate(val, "Europe/Brussels", "dd/MM/yyyy");
        }
      }
      obj[h] = val;
    });
    return obj;
  });
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}