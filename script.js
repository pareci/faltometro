const STORAGE_KEY = "faltometro_v5_subjects";
const LEGACY_KEYS = ["faltometro_v4_subjects", "faltometro_v3_subjects", "faltometro_v2_subjects"];
const days = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta"];
const turns = [
  { key: "manha", label: "manhã" },
  { key: "tarde", label: "tarde" }
];

const form = document.getElementById("subjectForm");
const scheduleGrid = document.getElementById("scheduleGrid");
const dashboard = document.getElementById("dashboard");
const clearAllBtn = document.getElementById("clearAllBtn");
const template = document.getElementById("subjectCardTemplate");

let subjects = loadSubjects();

function buildScheduleInputs() {
  scheduleGrid.innerHTML = `
    <div></div><div class="turn-label">Manhã</div><div class="turn-label">Tarde</div>
  `;

  days.forEach((day) => {
    const row = document.createElement("div");
    row.className = "day-row";
    row.innerHTML = `
      <div class="day-name">${day}</div>
      <input type="number" min="0" step="1" value="0" data-day="${day}" data-turn="manha" aria-label="${day} de manhã" />
      <input type="number" min="0" step="1" value="0" data-day="${day}" data-turn="tarde" aria-label="${day} de tarde" />
    `;
    scheduleGrid.appendChild(row);
  });
}

function emptySchedule() {
  const schedule = {};
  days.forEach((day) => {
    schedule[day] = { manha: 0, tarde: 0 };
  });
  return schedule;
}

function normalizeSubject(subject) {
  const normalized = {
    id: subject.id || createId(),
    name: subject.name || "Cadeira sem nome",
    totalClasses: toInt(subject.totalClasses),
    missedClasses: toInt(subject.missedClasses),
    schedule: subject.schedule || emptySchedule(),
    absenceLog: Array.isArray(subject.absenceLog) ? subject.absenceLog : []
  };

  const fullSchedule = emptySchedule();
  days.forEach((day) => {
    turns.forEach((turn) => {
      fullSchedule[day][turn.key] = toInt(normalized.schedule?.[day]?.[turn.key]);
    });
  });
  normalized.schedule = fullSchedule;

  return normalized;
}

function loadSubjects() {
  const keysToTry = [STORAGE_KEY, ...LEGACY_KEYS];

  for (const key of keysToTry) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(parsed)) {
        const normalized = parsed.map(normalizeSubject);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
        return normalized;
      }
    } catch {
      // Ignora dados corrompidos e tenta a próxima chave.
    }
  }

  return [];
}

function saveSubjects() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(subjects));
}

function createId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function toInt(value) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function getScheduleFromForm() {
  const schedule = emptySchedule();

  scheduleGrid.querySelectorAll("input").forEach((input) => {
    const day = input.dataset.day;
    const turn = input.dataset.turn;
    schedule[day][turn] = toInt(input.value);
  });

  return schedule;
}

function getActiveSlots(subject) {
  const slots = [];

  days.forEach((day) => {
    turns.forEach((turn) => {
      const credits = toInt(subject.schedule?.[day]?.[turn.key]);
      if (credits > 0) {
        slots.push({
          key: `${day}-${turn.key}`,
          day,
          turn: turn.key,
          label: `${day} ${turn.label}`,
          credits
        });
      }
    });
  });

  return slots;
}

function getRisk(absencePercent, total, missed, remaining, activeSlots) {
  const reachesForbiddenOnNext = activeSlots.some((slot) => {
    const nextPercent = total > 0 ? ((missed + slot.credits) / total) * 100 : 0;
    return nextPercent >= 25 || slot.credits > remaining;
  });

  if (total <= 0) {
    return { color: "green", label: "Sem dados", banner: "" };
  }

  if (absencePercent >= 25 || remaining <= 0) {
    return {
      color: "red",
      label: "PROÍBIDO FALTAR",
      banner: "PROÍBIDO FALTAR: você atingiu o limite real de faltas desta cadeira."
    };
  }

  if (reachesForbiddenOnNext) {
    return {
      color: "red",
      label: "PROÍBIDO FALTAR",
      banner: "PROÍBIDO FALTAR: uma próxima falta cadastrada pode chegar ou passar de 25%."
    };
  }

  if (absencePercent <= 10) return { color: "green", label: "Seguro", banner: "" };
  if (absencePercent <= 15) return { color: "yellow", label: "Atenção", banner: "" };
  if (absencePercent <= 20) return { color: "orange", label: "Risco moderado", banner: "" };

  return {
    color: "red",
    label: "Perigo",
    banner: "Zona vermelha: você está muito perto do limite de 25%."
  };
}

function calculate(subject) {
  const total = Math.max(0, toInt(subject.totalClasses));
  const missed = Math.max(0, toInt(subject.missedClasses));
  const allowed = Math.floor(total * 0.25);
  const remaining = Math.max(0, allowed - missed);
  const absencePercent = total > 0 ? (missed / total) * 100 : 0;
  const progressPercent = total > 0 ? Math.min(100, (Math.min(absencePercent, 25) / 25) * 100) : 0;
  const activeSlots = getActiveSlots(subject);
  const risk = getRisk(absencePercent, total, missed, remaining, activeSlots);

  return { total, missed, allowed, remaining, absencePercent, progressPercent, activeSlots, risk };
}

function pluralize(value, singular, plural) {
  return value === 1 ? singular : plural;
}

function formatComboPart(count, label) {
  return `${count}× ${label}`;
}

function generateCombinations(slots, remaining) {
  if (remaining <= 0 || slots.length === 0) return [];

  const results = [];
  const seen = new Set();

  function addCombo(counts) {
    const used = counts.reduce((sum, count, index) => sum + count * slots[index].credits, 0);
    if (used <= 0 || used > remaining) return;

    const parts = counts
      .map((count, index) => count > 0 ? formatComboPart(count, slots[index].label) : "")
      .filter(Boolean);

    const key = parts.join("|");
    if (!key || seen.has(key)) return;
    seen.add(key);

    results.push({
      text: parts.join(" + "),
      used,
      variety: parts.length,
      events: counts.reduce((sum, count) => sum + count, 0)
    });
  }

  // Opções com apenas um dia/turno.
  slots.forEach((slot, index) => {
    const count = Math.floor(remaining / slot.credits);
    if (count > 0) {
      const counts = Array(slots.length).fill(0);
      counts[index] = count;
      addCombo(counts);
    }
  });

  // Opções combinando dois dias/turnos, boas para casos como "2 segundas e 2 quartas".
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const maxI = Math.floor(remaining / slots[i].credits);
      for (let countI = 0; countI <= maxI; countI++) {
        const left = remaining - countI * slots[i].credits;
        const countJ = Math.floor(left / slots[j].credits);
        if (countI + countJ <= 0) continue;
        const counts = Array(slots.length).fill(0);
        counts[i] = countI;
        counts[j] = countJ;
        addCombo(counts);
      }
    }
  }

  // Uma combinação equilibrada usando todos os turnos ativos, quando possível.
  const balancedCounts = Array(slots.length).fill(0);
  let left = remaining;
  let moved = true;
  while (moved) {
    moved = false;
    for (let i = 0; i < slots.length; i++) {
      if (left >= slots[i].credits) {
        balancedCounts[i] += 1;
        left -= slots[i].credits;
        moved = true;
      }
    }
  }
  addCombo(balancedCounts);

  return results
    .sort((a, b) =>
      b.used - a.used ||
      b.variety - a.variety ||
      b.events - a.events ||
      a.text.localeCompare(b.text)
    )
    .slice(0, 8);
}

function renderAbsenceButtons(container, subject, calc) {
  container.innerHTML = "";

  if (calc.activeSlots.length === 0) {
    container.innerHTML = `<div class="combo-item"><span>Nenhum turno cadastrado.</span><strong>Preencha a grade semanal</strong></div>`;
    return;
  }

  calc.activeSlots.forEach((slot) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "absence-btn";

    const nextMissed = calc.missed + slot.credits;
    const nextPercent = calc.total > 0 ? (nextMissed / calc.total) * 100 : 0;
    const exceedsRealLimit = slot.credits > calc.remaining;
    const reachesTwentyFive = nextPercent >= 25;

    if (exceedsRealLimit || reachesTwentyFive) {
      button.disabled = true;
      button.classList.add("danger");
      button.textContent = `PROÍBIDO: ${slot.label} (+${slot.credits})`;
    } else {
      if (calc.remaining - slot.credits === 0 || nextPercent >= 20) {
        button.classList.add("warning");
      }
      button.textContent = `Falta ${slot.label} (+${slot.credits})`;
      button.addEventListener("click", () => {
        subject.missedClasses = toInt(subject.missedClasses) + slot.credits;
        subject.absenceLog = Array.isArray(subject.absenceLog) ? subject.absenceLog : [];
        subject.absenceLog.push({
          amount: slot.credits,
          label: slot.label,
          createdAt: new Date().toISOString()
        });
        saveSubjects();
        render();
      });
    }

    container.appendChild(button);
  });
}

function renderCombinations(container, intro, calc) {
  const combos = generateCombinations(calc.activeSlots, calc.remaining);

  if (calc.remaining <= 0) {
    intro.textContent = "Você não tem créditos de falta sobrando nessa cadeira.";
    container.innerHTML = `<div class="combo-item"><span>Status</span><strong>PROÍBIDO FALTAR</strong></div>`;
    return;
  }

  if (calc.activeSlots.length === 0) {
    intro.textContent = "Cadastre pelo menos um turno com créditos para o cálculo ficar útil.";
    container.innerHTML = `<div class="combo-item"><span>Sem grade semanal</span><strong>Sem combinações</strong></div>`;
    return;
  }

  intro.textContent = `Você ainda tem ${calc.remaining} ${pluralize(calc.remaining, "crédito", "créditos")} de falta. Exemplos possíveis:`;

  if (combos.length === 0) {
    container.innerHTML = `<div class="combo-item"><span>Nenhuma combinação cabe no limite restante.</span><strong>Evite faltar</strong></div>`;
    return;
  }

  container.innerHTML = "";
  combos.forEach((combo) => {
    const item = document.createElement("div");
    item.className = "combo-item";
    item.innerHTML = `<span>${combo.text}</span><strong>${combo.used}/${calc.remaining}</strong>`;
    container.appendChild(item);
  });
}

function renderSchedule(container, subject) {
  container.innerHTML = "";
  days.forEach((day) => {
    const manha = toInt(subject.schedule?.[day]?.manha);
    const tarde = toInt(subject.schedule?.[day]?.tarde);
    const row = document.createElement("div");
    row.className = "mini-row";
    row.innerHTML = `<span>${day}</span><strong>Manhã ${manha} • Tarde ${tarde}</strong>`;
    container.appendChild(row);
  });
}

function render() {
  subjects = subjects.map(normalizeSubject);
  saveSubjects();
  dashboard.innerHTML = "";

  if (subjects.length === 0) {
    dashboard.innerHTML = `<div class="empty-state"><h2>Nenhuma cadeira cadastrada ainda.</h2><p>Adicione uma disciplina para iniciar seu controle de faltas.</p></div>`;
    return;
  }

  subjects.forEach((subject) => {
    const calc = calculate(subject);
    const card = template.content.cloneNode(true);
    const article = card.querySelector(".subject-card");

    card.querySelector(".subject-title").textContent = subject.name;
    card.querySelector(".total-value").textContent = calc.total;
    card.querySelector(".missed-value").textContent = calc.missed;
    card.querySelector(".allowed-value").textContent = calc.allowed;
    card.querySelector(".remaining-value").textContent = calc.remaining;
    card.querySelector(".absence-percent").textContent = `${calc.absencePercent.toFixed(1)}% / 25%`;
    card.querySelector(".risk-label").textContent = calc.risk.label;

    const progressFill = card.querySelector(".progress-fill");
    progressFill.style.width = `${calc.progressPercent}%`;
    progressFill.classList.add(calc.risk.color);

    const banner = card.querySelector(".danger-banner");
    if (calc.risk.banner) {
      banner.textContent = calc.risk.banner;
      banner.classList.remove("hidden");
    }

    renderAbsenceButtons(card.querySelector(".absence-buttons"), subject, calc);
    renderSchedule(card.querySelector(".mini-schedule"), subject);

    const undoBtn = card.querySelector(".undo-btn");
    if (!subject.absenceLog.length) {
      undoBtn.disabled = true;
      undoBtn.textContent = "Nenhuma falta registrada para desfazer";
    } else {
      const last = subject.absenceLog[subject.absenceLog.length - 1];
      undoBtn.textContent = `Desfazer última: ${last.label} (-${last.amount})`;
      undoBtn.addEventListener("click", () => {
        const removed = subject.absenceLog.pop();
        subject.missedClasses = Math.max(0, toInt(subject.missedClasses) - toInt(removed.amount));
        saveSubjects();
        render();
      });
    }

    card.querySelector(".delete-btn").addEventListener("click", () => {
      subjects = subjects.filter((item) => item.id !== subject.id);
      saveSubjects();
      render();
    });

    dashboard.appendChild(article);
  });
}

form.addEventListener("submit", (event) => {
  event.preventDefault();

  const name = document.getElementById("subjectName").value.trim();
  const totalClasses = toInt(document.getElementById("totalClasses").value);
  const missedClasses = toInt(document.getElementById("missedClasses").value);

  if (!name || totalClasses <= 0) return;

  subjects.unshift({
    id: createId(),
    name,
    totalClasses,
    missedClasses,
    schedule: getScheduleFromForm(),
    absenceLog: []
  });

  saveSubjects();
  form.reset();
  buildScheduleInputs();
  document.getElementById("missedClasses").value = 0;
  render();
});

clearAllBtn.addEventListener("click", () => {
  const confirmed = confirm("Tem certeza que deseja apagar todas as cadeiras?");
  if (!confirmed) return;
  subjects = [];
  saveSubjects();
  render();
});

buildScheduleInputs();
render();
