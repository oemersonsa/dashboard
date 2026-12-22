import { state, saveState } from "../../core/state.js";
import { apiRequest, saveSession, clearSession, loadSession } from "../../core/api.js";
import { toastSuccess, toastError } from "../../ui/toast.js";

let authMode = "login";
let authView = "form";
let bound = false;
let lastUsername = "";
let lastRecoveryCode = "";

const EYE_ICONS = {
  show: '<svg class="icon-eye" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg><svg class="icon-eye-off" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/><path d="m3 3 18 18"/></svg>'
};

export function init() {
  render();
  if (!bound) { bindEvents(); bound = true; }
}

function render() {
  const u = document.getElementById("authUsername");
  const p = document.getElementById("authPassword");
  const sb = document.getElementById("authSubmitButton");
  const at = document.getElementById("authTitle");
  const as = document.getElementById("authSubtitle");
  const hint = document.getElementById("authPasswordHint");
  const modeSwitch = document.getElementById("authModeSwitch");
  const normalPanel = document.getElementById("authNormalPanel");
  const recoveryPanel = document.getElementById("authRecoveryPanel");
  const donePanel = document.getElementById("authRecoveryDonePanel");
  const forgot = document.getElementById("authForgotButton");
  const newCode = document.getElementById("recoveryNewCode");

  const hasExisting = Boolean(state.auth?.username);
  if (!authMode || (hasExisting && authMode === "create")) {
    authMode = hasExisting ? "login" : "create";
  }

  const isRecover = authView === "recover";
  const isDone = authView === "done";
  const isForm = authView === "form";

  document.getElementById("authModeLoginButton")
    ?.classList.toggle("active", authMode === "login");
  document.getElementById("authModeCreateButton")
    ?.classList.toggle("active", authMode === "create");

  if (modeSwitch) modeSwitch.hidden = !isForm;
  if (normalPanel) normalPanel.hidden = !isForm;
  if (recoveryPanel) recoveryPanel.hidden = !isRecover;
  if (donePanel) donePanel.hidden = !isDone;
  if (forgot) forgot.hidden = !isForm || authMode !== "login";

  if (isRecover) {
    if (at) at.textContent = "Recuperar acesso";
    if (as) as.textContent = "Envie um código para seu e-mail ou use seu código de recuperação para criar uma nova senha.";
  } else if (isDone) {
    if (at) at.textContent = "Senha redefinida";
    if (as) as.textContent = "Guarde o novo código de recuperação para não perder o acesso.";
  } else if (authMode === "create") {
    if (at) at.textContent = "Criar acesso";
    if (as) as.textContent = "Crie um acesso local simples para proteger seu dashboard nesta maquina.";
  } else {
    if (at) at.textContent = "Fazer login";
    if (as) as.textContent = "Use seu acesso local para entrar no dashboard.";
  }
  if (sb) sb.textContent = authMode === "create" ? "Criar acesso" : "Entrar";

  if (u) {
    u.value = authMode === "create" ? "" : (state.auth?.username || lastUsername || "");
    u.placeholder = state.auth?.username || lastUsername || "Seu e-mail ou usuário";
    const userLabel = u.closest(".fg")?.querySelector("label");
    if (userLabel) userLabel.textContent = authMode === "create" ? "Usuário" : "E-mail ou usuário";
  }
  const emailField = document.getElementById("authEmailField");
  if (emailField) emailField.hidden = !(isForm && authMode === "create");
  const emailInput = document.getElementById("authEmail");
  if (emailInput && authMode === "create") emailInput.value = "";
  if (p) {
    p.value = isForm ? "" : p.value;
    p.type = "password";
    p.autocomplete = authMode === "create" ? "new-password" : "current-password";
    p.minLength = authMode === "create" ? 12 : 0;
  }
  resetPasswordToggle("authPasswordToggle", "authPassword");
  if (hint) hint.hidden = authMode !== "create" || !isForm;
  if (newCode) newCode.textContent = lastRecoveryCode || "";

  if (isRecover) {
    const recoveryUsername = document.getElementById("recoveryUsername");
    if (recoveryUsername && !recoveryUsername.value) {
      recoveryUsername.value = state.auth?.username || lastUsername || u?.value || "";
    }
  }
}

function resetPasswordToggle(buttonId, inputId) {
  const button = document.getElementById(buttonId);
  const input = document.getElementById(inputId);
  if (!button || !input) return;
  input.type = "password";
  button.classList.remove("is-visible");
  button.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-label", "Mostrar senha");
  button.setAttribute("title", "Mostrar senha");
}

function bindPasswordToggle(button) {
  const input = document.getElementById(button.dataset.passwordToggle || "");
  if (!input) return;
  if (!button.querySelector("svg")) button.innerHTML = EYE_ICONS.show;
  button.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.classList.toggle("is-visible", show);
    button.setAttribute("aria-pressed", String(show));
    button.setAttribute("aria-label", show ? "Ocultar senha" : "Mostrar senha");
    button.setAttribute("title", show ? "Ocultar senha" : "Mostrar senha");
  });
}

function openRecovery() {
  authView = "recover";
  const recoveryUsername = document.getElementById("recoveryUsername");
  if (recoveryUsername) {
    recoveryUsername.value = document.getElementById("authUsername")?.value.trim()
      || state.auth?.username
      || lastUsername
      || "";
  }
  render();
  document.getElementById("recoveryCode")?.focus();
}

function closeRecovery() {
  authView = "form";
  authMode = "login";
  ["recoveryCode", "recoveryPassword", "recoveryPasswordConfirm"].forEach((id) => {
    const input = document.getElementById(id);
    if (input) input.value = "";
  });
  resetPasswordToggle("recoveryPasswordToggle", "recoveryPassword");
  render();
}

async function copyRecoveryCode() {
  const code = lastRecoveryCode;
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    toastSuccess("Código copiado");
  } catch {
    const input = document.createElement("textarea");
    input.value = code;
    input.setAttribute("readonly", "");
    input.style.position = "fixed";
    input.style.opacity = "0";
    document.body.appendChild(input);
    input.select();
    try {
      document.execCommand("copy");
      toastSuccess("Código copiado");
    } catch {
      toastError("Não foi possível copiar o código");
    } finally {
      document.body.removeChild(input);
    }
  }
}

async function requestEmailCode() {
  const email = document.getElementById("recoveryUsername")?.value.trim() || "";
  const button = document.getElementById("recoverySendEmailButton");
  if (!email.includes("@")) return toastError("Informe seu e-mail no campo acima para receber o código.");
  if (button) button.disabled = true;
  try {
    await apiRequest("/api/auth/recover-email", {
      method: "POST",
      requiresAuth: false,
      body: JSON.stringify({ email })
    });
    toastSuccess("Se o e-mail tiver uma conta, enviamos um código de recuperação.");
    document.getElementById("recoveryCode")?.focus();
  } catch {
    toastError("Não foi possível enviar o código agora. Tente novamente em instantes.");
  } finally {
    if (button) button.disabled = false;
  }
}

async function handleRecover() {
  const username = document.getElementById("recoveryUsername")?.value.trim();
  const recoveryCode = document.getElementById("recoveryCode")?.value.trim();
  const newPassword = document.getElementById("recoveryPassword")?.value || "";
  const confirmation = document.getElementById("recoveryPasswordConfirm")?.value || "";
  const button = document.getElementById("recoverySubmitButton");

  if (!username || !recoveryCode || !newPassword || !confirmation) {
    return toastError("Preencha usuário, código e nova senha");
  }
  if (newPassword.length < 12) return toastError("A nova senha precisa ter pelo menos 12 caracteres.");
  if (newPassword !== confirmation) return toastError("A confirmação não corresponde à nova senha.");
  if (button) button.disabled = true;

  try {
    const result = await apiRequest("/api/auth/recover", {
      method: "POST",
      requiresAuth: false,
      body: JSON.stringify({ username, recoveryCode, newPassword })
    });
    if (!result?.recoveryCode) return toastError("Não foi possível redefinir a senha");

    lastUsername = username;
    lastRecoveryCode = result.recoveryCode;
    authView = "done";
    ["recoveryCode", "recoveryPassword", "recoveryPasswordConfirm"].forEach((id) => {
      const input = document.getElementById(id);
      if (input) input.value = "";
    });
    render();
    toastSuccess("Senha redefinida com sucesso");
  } catch (error) {
    const message = error?.message === "invalid_recovery_code"
      ? "Usuário ou código de recuperação inválido. Se você nunca gerou um código, entre e crie um em Minha conta → Segurança."
      : error?.message === "password_too_short"
        ? "A nova senha precisa ter pelo menos 12 caracteres."
        : error?.message === "too_many_requests"
          ? "Muitas tentativas. Aguarde um minuto e tente novamente."
          : "Não foi possível redefinir a senha.";
    toastError(message);
  } finally {
    if (button) button.disabled = false;
  }
}

function bindEvents() {
  document.getElementById("authModeLoginButton")
    ?.addEventListener("click", () => { authMode = "login"; authView = "form"; render(); });
  document.getElementById("authModeCreateButton")
    ?.addEventListener("click", () => { authMode = "create"; authView = "form"; render(); });
  document.getElementById("authSubmitButton")
    ?.addEventListener("click", handleSubmit);
  document.getElementById("authForgotButton")
    ?.addEventListener("click", openRecovery);
  document.getElementById("recoverySendEmailButton")
    ?.addEventListener("click", requestEmailCode);
  document.getElementById("recoverySubmitButton")
    ?.addEventListener("click", handleRecover);
  document.getElementById("recoveryCancelButton")
    ?.addEventListener("click", closeRecovery);
  document.getElementById("recoveryCopyButton")
    ?.addEventListener("click", copyRecoveryCode);
  document.getElementById("recoveryDoneButton")
    ?.addEventListener("click", closeRecovery);

  document.querySelectorAll("[data-password-toggle]").forEach(bindPasswordToggle);

  ["authUsername", "authEmail", "authPassword"].forEach((id) => {
    document.getElementById(id)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); handleSubmit(); }
    });
  });
  ["recoveryUsername", "recoveryCode", "recoveryPassword", "recoveryPasswordConfirm"].forEach((id) => {
    document.getElementById(id)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); handleRecover(); }
    });
  });
}

async function handleSubmit() {
  const username = document.getElementById("authUsername")?.value.trim();
  const password = document.getElementById("authPassword")?.value;
  if (!username || !password) return toastError("Preencha usuário e senha");

  if (authMode === "create") {
    if (password.length < 12) return toastError("Use uma senha com pelo menos 12 caracteres.");
    try {
      const email = document.getElementById("authEmail")?.value.trim() || "";
      const r = await apiRequest("/api/auth/register", {
        method: "POST",
        requiresAuth: false,
        body: JSON.stringify({ username, password, email })
      });
      if (!r?.sessionToken) return toastError("Erro ao criar acesso");

      // A conta nova começa sem dados de negócio herdados da sessão anterior.
      state.platforms = [];
      state.db = {};
      state.goals = {};
      state.auth = { provider: "local", username, password: "" };
      saveSession(username, "local", r.sessionToken);
      saveState({ localOnly: true });

      if (!await window.dashboard.loadBusinessStateFromServer()) return;
      // A conta nova começa com o estado vazio confirmado pelo servidor.
      // O renderScreen vai detectar platforms.length === 0 e ir para setup.

      authView = "form";
      toastSuccess("Acesso criado. Defina um código de recuperação em Minha conta → Segurança.");
      window.dashboard.setActiveScreen("dashboard");
      window.dashboard.renderScreen();
    } catch (e) {
      toastError(e?.message === "user_already_exists"
        ? "Esse usuário já existe"
        : e?.message === "email_already_exists"
          ? "Esse e-mail já está em uso"
          : e?.message === "invalid_email"
            ? "Informe um e-mail válido ou deixe o campo vazio"
            : "Não foi possível criar o acesso");
    }
    return;
  }

  // Login
  try {
    const r = await apiRequest("/api/auth/login", {
      method: "POST",
      requiresAuth: false,
      body: JSON.stringify({ username, password })
    });
    if (!r?.sessionToken) return toastError("Erro ao fazer login");

    const loggedUsername = r.username || username;
    lastUsername = loggedUsername;
    authView = "form";
    state.auth = { provider: "local", username: loggedUsername, password: "" };
    saveSession(loggedUsername, "local", r.sessionToken);
    saveState({ localOnly: true });

    const loaded = await loadRemoteState();
    if (!loaded) return;

    window.dashboard.setActiveScreen("dashboard");
    window.dashboard.renderScreen();
  } catch {
    toastError("Usuário ou senha inválidos");
  }
}

async function loadRemoteState() {
  return window.dashboard.loadBusinessStateFromServer();
}

export async function handleLogout() {
  const session = loadSession();
  if (session?.serverSessionToken) {
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
    } catch (e) {
      console.warn("Falha ao encerrar sessão:", e);
    }
  }
  clearSession();
  authMode = "login";
  authView = "form";
  state.auth = null;
  state.platforms = [];
  state.db = {};
  state.periods = [];
  state.goals = {};
  window.dashboard.setActiveScreen("dashboard");
  window.dashboard.renderScreen();
}
