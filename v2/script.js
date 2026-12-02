// ⚠️ COLLEZ ICI L'URL DE VOTRE APPLICATION WEB GOOGLE APPS SCRIPT
const API_URL = "https://script.google.com/macros/s/AKfycbxjmLbu_iVPdnoz9GNpjiVAvh7XQ_nqyHrKaRqJaCWF8_mzxirY3CP1_hNo4f0_1CfsmQ/exec";

const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);

let session = loadSession();
let selectedExerciseIdx = 0;

function loadSession() {
  try {
    return JSON.parse(sessionStorage.getItem("mkp_session")) || null;
  } catch {
    return null;
  }
}

function saveSession(data) {
  session = data;
  sessionStorage.setItem("mkp_session", JSON.stringify(data));
}

function clearSession() {
  session = null;
  sessionStorage.removeItem("mkp_session");
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2500);
}

function modal(title, body) {
  $("#modalContent").innerHTML = `<h2>${title}</h2>${body}`;
  $("#modalBackdrop").classList.remove("hidden");
}

function closeModal() {
  $("#modalBackdrop").classList.add("hidden");
}

// Appel générique vers Google Apps Script (text/plain évite les blocages CORS preflight)
async function callApi(payload) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload)
  });
  return await res.json();
}

// Convertit une URL YouTube classique ou Shorts en URL intégrable (embed)
function renderVideoPlayer(url) {
  if (!url) {
    return `<div class="video-placeholder" style="border-radius:14px;height:160px;">
      <small>Aucune vidéo associée à cet exercice</small>
    </div>`;
  }
  const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (ytMatch) {
    return `<iframe class="video-embed" src="https://www.youtube.com/embed/${ytMatch[1]}" allowfullscreen></iframe>`;
  }
  return `<video controls playsinline style="width:100%;border-radius:12px" src="${esc(url)}"></video>`;
}

// --- GESTION DE L'ÉCRAN DE CONNEXION ---
let loginRole = "patient";
$$("[data-login-role]").forEach(btn => {
  btn.onclick = () => {
    loginRole = btn.dataset.loginRole;
    $$("[data-login-role]").forEach(b => b.classList.toggle("active", b === btn));
    $("#patientIdGroup").classList.toggle("hidden", loginRole === "kine");
    $("#loginError").classList.add("hidden");
  };
});

$("#loginForm").onsubmit = async (e) => {
  e.preventDefault();
  const id = $("#loginId").value.trim();
  const pin = $("#loginPin").value.trim();
  const btn = $("#loginSubmitBtn");
  const errBox = $("#loginError");

  errBox.classList.add("hidden");
  btn.disabled = true;
  btn.textContent = "Connexion en cours...";

  try {
    const res = await callApi({ action: "login", role: loginRole, id, pin });
    if (!res.success) {
      errBox.textContent = res.error || "Erreur d'authentification.";
      errBox.classList.remove("hidden");
    } else {
      saveSession({ ...res, credentials: { role: loginRole, id, pin } });
      initApp();
    }
  } catch (err) {
    errBox.textContent = "Impossible de joindre le serveur Google Sheets. Vérifiez API_URL.";
    errBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.textContent = "Accéder à mon espace";
  }
};

$("#logoutBtn").onclick = () => {
  clearSession();
  location.reload();
};

$("#syncBtn").onclick = async () => {
  if (!session?.credentials) return;
  toast("Actualisation...");
  const res = await callApi({ action: "login", ...session.credentials });
  if (res.success) {
    saveSession({ ...res, credentials: session.credentials });
    initApp();
    toast("Données à jour ✓");
  }
};

// --- INITIALISATION DE L'INTERFACE SELON LE RÔLE ---
function initApp() {
  if (!session) return;
  $("#loginScreen").classList.add("hidden");
  $("#appShell").classList.remove("hidden");

  if (session.role === "patient") {
    $("#patientView").classList.remove("hidden");
    $("#patientNav").classList.remove("hidden");
    $("#kineView").classList.add("hidden");
    renderPatientDashboard();
  } else {
    $("#kineView").classList.remove("hidden");
    $("#patientView").classList.add("hidden");
    $("#patientNav").classList.add("hidden");
    renderKineDashboard();
  }
}

// --- VUE PATIENT ---
function renderPatientDashboard() {
  const p = session.patient;
  const exercises = session.exercises || [];
  const rdvs = session.appointments || [];

  // Date du jour dynamique
  const todayStr = new Date().toLocaleDateString("fr-BE", { weekday: "long", day: "numeric", month: "long" });
  $("#todayDateLabel").textContent = todayStr.toUpperCase();

  $("#patientFirstName").textContent = (p.Nom_Complet || "Patient").split(" ")[0];
  $("#patientProgramLabel").textContent = p.Programme_Actif || "Votre programme personnalisé";
  $("#patientIdBadge").textContent = p.ID_Patient;

  // Prochain rendez-vous
  const upcoming = rdvs.filter(r => r.Statut !== "Effectué" && r.Statut !== "Annulé");
  $("#rdvCount").textContent = upcoming.length;
  if (upcoming.length > 0) {
    $("#nextAppointment").textContent = `${upcoming[0].Date_RDV} · ${upcoming[0].Heure_RDV}`;
    $("#nextAppointmentMotif").textContent = upcoming[0].Motif_Seance || "Séance de suivi";
  } else {
    $("#nextAppointment").textContent = "Aucun rendez-vous à venir";
    $("#nextAppointmentMotif").textContent = "Cliquez sur › pour proposer un créneau";
  }

  // Liste des exercices
  const list = $("#exerciseList");
  list.innerHTML = exercises.map((ex, idx) => {
    const isDone = String(ex.Fait_Aujourdhui).toUpperCase() === "OUI";
    return `
      <div class="exercise-row ${idx === selectedExerciseIdx ? "selected" : ""}" data-select="${idx}">
        <button class="check ${isDone ? "done" : ""}" data-check="${ex.ID_Exercice}">${isDone ? "✓" : ""}</button>
        <div class="row-text">
          <strong>${esc(ex.Exercice)}</strong>
          <small>${esc(ex.Series_Reps)} · Repos ${esc(ex.Repos)}</small>
        </div>
        <span class="row-meta">▶</span>
      </div>`;
  }).join("") || '<div class="empty">Aucun exercice prescrit pour le moment.</div>';

  // Compteurs
  const doneCount = exercises.filter(ex => String(ex.Fait_Aujourdhui).toUpperCase() === "OUI").length;
  $("#donePill").textContent = `${doneCount} / ${exercises.length}`;
  $("#weeklyPercent").textContent = exercises.length ? Math.round((doneCount / exercises.length) * 100) + "%" : "0%";

  // Carte vedette (exercice sélectionné)
  if (exercises[selectedExerciseIdx]) {
    const current = exercises[selectedExerciseIdx];
    $("#featuredTag").textContent = `EXERCICE ${String(selectedExerciseIdx + 1).padStart(2, "0")}`;
    $("#featuredName").textContent = current.Exercice;
    $("#featuredConsigne").textContent = current.Message_Consigne || "Suivez les consignes habituelles de votre kiné.";
    $("#featuredSeries").textContent = `◷ ${current.Series_Reps}`;
    $("#featuredRepos").textContent = `⌛ Repos : ${current.Repos}`;

    const openCurrentModal = () => {
      modal(`▶ ${esc(current.Exercice)}`, `
        ${renderVideoPlayer(current.Video_URL)}
        <p style="margin-top:14px;"><b>Posologie :</b> ${esc(current.Series_Reps)} (Repos : ${esc(current.Repos)})</p>
        <div class="consigne-box">${esc(current.Message_Consigne || "Aucune consigne spécifique.")}</div>
        <button class="primary" id="modalDoneBtn">Marquer comme terminé ✓</button>
      `);
      $("#modalDoneBtn").onclick = () => {
        toggleExerciseStatus(current.ID_Exercice, true);
        closeModal();
      };
    };

    $("#videoPlaceholder").onclick = openCurrentModal;
    $("#videoBtn").onclick = openCurrentModal;
  }

  // Événements de sélection et validation
  $$("[data-select]").forEach(row => {
    row.onclick = (e) => {
      if (e.target.dataset.check) return;
      selectedExerciseIdx = +row.dataset.select;
      renderPatientDashboard();
    };
  });

  $$("[data-check]").forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const exId = btn.dataset.check;
      const ex = exercises.find(x => String(x.ID_Exercice) === String(exId));
      const newState = String(ex.Fait_Aujourdhui).toUpperCase() !== "OUI";
      toggleExerciseStatus(exId, newState);
    };
  });
}

async function toggleExerciseStatus(exerciseId, done) {
  const ex = session.exercises.find(x => String(x.ID_Exercice) === String(exerciseId));
  if (!ex) return;

  // Mise à jour immédiate de l'interface
  ex.Fait_Aujourdhui = done ? "OUI" : "NON";
  saveSession(session);
  renderPatientDashboard();
  toast(done ? "Exercice validé et enregistré ✓" : "Exercice décoché");

  // Synchronisation avec Google Sheets
  await callApi({
    action: "toggleExercise",
    patientId: session.patient.ID_Patient,
    pin: session.credentials.pin,
    exerciseId: exerciseId,
    done: done
  });
}

// --- VUE KINÉ ---
function renderKineDashboard() {
  const patients = session.patients || [];
  const rdvs = session.appointments || [];

  $("#patientCount").textContent = patients.length;
  $("#kineRdvCount").textContent = rdvs.length;

  const avg = patients.length
    ? Math.round(patients.reduce((acc, p) => acc + (Number(p.Progression_Pct) * 100 || 0), 0) / patients.length)
    : 0;
  $("#avgProgress").textContent = avg + "%";

  $("#patientsList").innerHTML = patients.map(p => {
    const pct = Math.round((Number(p.Progression_Pct) || 0) * 100);
    return `
      <div class="patient-card">
        <div class="avatar">${esc(p.ID_Patient)}</div>
        <div class="patient-info">
          <strong>${esc(p.Nom_Complet)} <small>(PIN: ${esc(p.Code_PIN)})</small></strong>
          <small>${esc(p.Programme_Actif)} · ${pct}%</small>
          <div class="progress-bar"><span style="width:${pct}%"></span></div>
        </div>
      </div>`;
  }).join("") || '<div class="empty">Aucun patient enregistré.</div>';

  $("#kineRdvList").innerHTML = rdvs.map(r => `
    <div class="program-card">
      <div class="avatar">▦</div>
      <div class="patient-info">
        <strong>${esc(r.Nom_Patient)} (${esc(r.ID_Patient)})</strong>
        <small>${esc(r.Date_RDV)} à ${esc(r.Heure_RDV)} · ${esc(r.Motif_Seance)} [${esc(r.Statut)}]</small>
      </div>
    </div>
  `).join("") || '<div class="empty">Aucun rendez-vous.</div>';
}

// --- MODALES & ACTIONS ---
$("#editAppointment").onclick = () => {
  modal("Demander un rendez-vous", `
    <label>Date souhaitée</label><input id="apptDate" type="date">
    <label>Heure souhaitée</label><input id="apptTime" type="time" value="09:00">
    <label>Motif / Note pour le kiné</label><input id="apptMotif" placeholder="Ex: Séance de contrôle">
    <button class="primary" id="saveAppt">Envoyer la demande</button>
  `);
  $("#saveAppt").onclick = async () => {
    const dateVal = $("#apptDate").value;
    const timeVal = $("#apptTime").value;
    if (!dateVal || !timeVal) return toast("Veuillez choisir une date et une heure");

    const formattedDate = dateVal.split("-").reverse().join("/");
    await callApi({
      action: "updateAppointment",
      patientId: session.patient.ID_Patient,
      patientName: session.patient.Nom_Complet,
      date: formattedDate,
      time: timeVal,
      motif: $("#apptMotif").value
    });
    closeModal();
    toast("Demande de rendez-vous enregistrée ✓");
    $("#syncBtn").click();
  };
};

$("#addPatientBtn").onclick = () => {
  modal("Nouveau patient", `
    <label>Nom complet</label><input id="newPatName" placeholder="Ex: Lucas Bernard">
    <label>E-mail</label><input id="newPatEmail" type="email" placeholder="lucas@email.com">
    <label>Programme</label><input id="newPatProg" placeholder="Ex: Rééducation épaule">
    <button class="primary" id="confirmAddPat">Créer le patient &amp; sa fiche</button>
  `);
  $("#confirmAddPat").onclick = async () => {
    const name = $("#newPatName").value.trim();
    if (!name) return toast("Nom requis");
    const res = await callApi({
      action: "addPatient",
      kinePin: session.credentials.pin,
      name,
      email: $("#newPatEmail").value.trim(),
      program: $("#newPatProg").value.trim()
    });
    if (res.success) {
      closeModal();
      modal("Patient créé ✓", `<p>La fiche personnelle <b>${res.patientId}</b> a été créée dans Google Sheets.</p><p><b>Identifiant :</b> ${res.patientId}<br><b>Code PIN généré :</b> ${res.pin}</p>`);
      $("#syncBtn").click();
    }
  };
};

$("#addExerciseBtn").onclick = () => {
  const options = (session.patients || []).map(p => `<option value="${esc(p.ID_Patient)}">${esc(p.ID_Patient)} - ${esc(p.Nom_Complet)}</option>`).join("");
  modal("Prescrire un exercice", `
    <label>Patient destinataire</label><select id="exPatId">${options}</select>
    <label>Nom de l'exercice</label><input id="exName" placeholder="Ex: Squat contre le mur">
    <label>Séries × Répétitions</label><input id="exSeries" placeholder="Ex: 3 × 12 répétitions">
    <label>Repos</label><input id="exRepos" value="30 sec">
    <label>Message / Consigne</label><textarea id="exMsg" placeholder="Gardez le dos bien droit..."></textarea>
    <label>URL Vidéo (YouTube ou MP4)</label><input id="exUrl" placeholder="https://www.youtube.com/watch?v=...">
    <button class="primary" id="confirmAddEx">Ajouter à sa fiche</button>
  `);
  $("#confirmAddEx").onclick = async () => {
    const name = $("#exName").value.trim();
    if (!name) return toast("Nom de l'exercice requis");
    const res = await callApi({
      action: "addExercise",
      kinePin: session.credentials.pin,
      patientId: $("#exPatId").value,
      name,
      seriesReps: $("#exSeries").value,
      repos: $("#exRepos").value,
      message: $("#exMsg").value,
      videoUrl: $("#exUrl").value.trim()
    });
    if (res.success) {
      closeModal();
      toast("Exercice ajouté à la fiche du patient ✓");
    }
  };
};

$("#adviceBtn").onclick = () => modal("Conseils & sécurité", `<p>Effectuez chaque mouvement lentement et sans à-coups. Arrêtez immédiatement en cas de douleur aiguë et signalez-le lors de votre prochaine séance.</p>`);
$("#reminderBtn").onclick = () => modal("Rappel quotidien", `<p>Programmez une alarme sur votre téléphone à heure fixe pour ancrer votre routine.</p>`);
$("#progressDetails").onclick = () => {
  const done = (session.exercises || []).filter(e => String(e.Fait_Aujourdhui).toUpperCase() === "OUI").length;
  modal("Détail de votre suivi", `<p>Vous avez validé <b>${done} exercice(s) sur ${(session.exercises || []).length}</b> aujourd'hui. Votre kiné voit automatiquement cette progression sur son tableau de bord.</p>`);
};
$("#modalClose").onclick = closeModal;
$("#modalBackdrop").onclick = e => { if (e.target === $("#modalBackdrop")) closeModal(); };

$$(".bottom-nav button").forEach(b => b.onclick = () => {
  $$(".bottom-nav button").forEach(x => x.classList.toggle("active", x === b));
  const tab = b.dataset.tab;
  if (tab === "exercises") $("#exerciseList").scrollIntoView({ behavior: "smooth" });
  else if (tab === "progress") $("#progressDetails").click();
  else if (tab === "profile") modal("Mon profil", `<p><b>Nom :</b> ${esc(session.patient.Nom_Complet)}<br><b>Dossier :</b> ${esc(session.patient.ID_Patient)}<br><b>E-mail :</b> ${esc(session.patient.Email)}</p>`);
  else window.scrollTo({ top: 0, behavior: "smooth" });
});

if (session) initApp();