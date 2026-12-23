import { state, saveState, normalizePricingProfile } from "../../core/state.js";
import { MARKETPLACE_PRICING_PRESETS } from "../../core/constants.js";
import { parseMoney } from "../../core/format.js";
import { apiRequest, clearSession } from "../../core/api.js";
import { toastSuccess, toastError } from "../../ui/toast.js";
import { mountPlatformBuilder } from "../platforms/platforms.ui.js";

const profileByUser = new Map();
const profileRequests = new Map();
const loadedProfileUsers = new Set();
let bound = false;
let draftAvatar = "";
let profileDirty = false;
let formUsername = "";

function currentUsername() {
  return String(state.auth?.username || "").trim();
}

function normalizeProfile(profile = {}) {
  return {
    displayName: String(profile.displayName || ""),
    email: String(profile.email || ""),
    avatarData: String(profile.avatarData || ""),
    hasRecoveryCode: Boolean(profile.hasRecoveryCode)
  };
}

export function getCachedAccountProfile(username = currentUsername()) {
  return profileByUser.get(username) || { displayName: "", avatarData: "" };
}

function publishProfile(username, profile) {
  profileByUser.set(username, normalizeProfile(profile));
  loadedProfileUsers.add(username);
  window.dispatchEvent(new CustomEvent("dashboard:account-profile-updated", {
    detail: { username }
  }));
}

export function loadAccountProfile() {
  const username = currentUsername();
  if (!username) return Promise.resolve({ displayName: "", avatarData: "" });
  if (loadedProfileUsers.has(username)) return Promise.resolve(getCachedAccountProfile(username));
  if (profileRequests.has(username)) return profileRequests.get(username);

  const request = apiRequest("/api/auth/profile")
    .then((result) => {
      const profile = normalizeProfile(result?.profile);
      publishProfile(username, profile);
      return profile;
    })
    .catch((error) => {
      console.error("Falha ao carregar perfil:", error);
      return getCachedAccountProfile(username);
    })
    .finally(() => profileRequests.delete(username));
  profileRequests.set(username, request);
  return request;
}

function avatarInitial(displayName, username = currentUsername()) {
  const name = String(displayName || username || "U").trim();
  return Array.from(name)[0]?.toLocaleUpperCase("pt-BR") || "U";
}

function renderPhoto(profile) {
  const image = document.getElementById("accountPhotoImage");
  const initial = document.getElementById("accountPhotoInitial");
  const preview = document.getElementById("accountPhotoPreview");
  if (!image || !initial || !preview) return;

  const hasImage = Boolean(profile.avatarData);
  image.hidden = !hasImage;
  initial.hidden = hasImage;
  const removeButton = document.getElementById("accountRemovePhotoButton");
  if (removeButton) removeButton.hidden = !hasImage;
  if (hasImage) image.src = profile.avatarData;
  else image.removeAttribute("src");
  initial.textContent = avatarInitial(profile.displayName);
  preview.setAttribute("aria-label", hasImage ? "Prévia da foto do perfil" : "Prévia das iniciais do perfil");
}

function renderRecoveryStatus(profile) {
  const status = document.getElementById("accountRecoveryStatus");
  const button = document.getElementById("accountGenerateRecoveryButton");
  const hasCode = Boolean(profile?.hasRecoveryCode);
  if (status) {
    status.textContent = hasCode
      ? "Código de recuperação ativo. Gere um novo para substituir o anterior."
      : "Gere um código para redefinir a senha caso esqueça. Ele é mostrado uma única vez.";
  }
  if (button) button.textContent = hasCode ? "Gerar novo código" : "Gerar código";
}

function mercadoLivreProfileKey() {
  const platform = (state.platforms || []).find((item) => String(item.key || "").toLowerCase().startsWith("mercado-livre"));
  return platform?.key || "mercado-livre";
}

function flexCostProfile() {
  const key = mercadoLivreProfileKey();
  const platform = (state.platforms || []).find((item) => item.key === key) || { key, name: "Mercado Livre" };
  state.pricing.profiles ||= {};
  return state.pricing.profiles[key] ||= normalizePricingProfile(platform, {}, MARKETPLACE_PRICING_PRESETS);
}

function renderFlexCost() {
  const input = document.getElementById("accountFlexCostInput");
  if (!input) return;
  const value = flexCostProfile()?.flexShippingCost;
  input.value = value === null || value === undefined ? "" : Number(value).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function saveFlexCost(event) {
  event.preventDefault();
  const input = document.getElementById("accountFlexCostInput");
  const button = document.getElementById("accountSaveFlexCostButton");
  const raw = input?.value.trim().replace(/R\$\s*/g, "").trim() || "";
  const parsed = raw ? parseMoney(raw) : null;
  if (raw && (!Number.isFinite(parsed) || parsed < 0)) return toastError("Informe um valor válido para o Flex (R$) ou deixe o campo vazio para remover.");
  const profile = flexCostProfile();
  profile.flexShippingCost = parsed;
  profile.sourceType = "custom";
  profile.lastReviewedAt = "";
  saveState();
  if (button) button.disabled = true;
  try {
    await window.dashboard?.saveNow?.();
    renderFlexCost();
    toastSuccess(parsed === null ? "Valor do Flex removido." : `Valor do Flex salvo: ${Number(parsed).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}. Pedidos do Mercado Livre com frete zerado passam a usá-lo.`);
  } catch {
    toastError("Valor salvo neste aparelho, mas não foi possível sincronizar agora.");
  } finally {
    if (button) button.disabled = false;
  }
}

function renderForm(profile) {
  document.getElementById("accountUsernameInput").value = currentUsername();
  const displayName = document.getElementById("accountDisplayNameInput");
  if (displayName) displayName.value = profile.displayName;
  const email = document.getElementById("accountEmailInput");
  if (email) email.value = profile.email || "";
  draftAvatar = profile.avatarData;
  renderPhoto(profile);
  renderRecoveryStatus(profile);
  renderFlexCost();
}

function readOptimizedAvatar(file) {
  if (!file || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    return Promise.reject(new Error("Escolha uma imagem PNG, JPG ou WebP."));
  }
  if (file.size > 8 * 1024 * 1024) {
    return Promise.reject(new Error("A imagem deve ter até 8 MB."));
  }

  return new Promise((resolve, reject) => {
    const sourceUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(sourceUrl);
      const scale = Math.min(1, 320 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) return reject(new Error("Não foi possível preparar a imagem."));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/webp", 0.82);
      if (data.length > 600_000) return reject(new Error("A imagem ficou muito grande. Escolha outra foto."));
      resolve(data);
    };
    image.onerror = () => {
      URL.revokeObjectURL(sourceUrl);
      reject(new Error("Não foi possível abrir essa imagem."));
    };
    image.src = sourceUrl;
  });
}

async function saveProfile() {
  const button = document.getElementById("accountSaveProfileButton");
  const displayName = document.getElementById("accountDisplayNameInput")?.value.trim() || "";
  const email = document.getElementById("accountEmailInput")?.value.trim() || "";
  if (displayName.length > 60) return toastError("O nome pode ter até 60 caracteres.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toastError("Informe um e-mail válido ou deixe o campo vazio.");

  if (button) button.disabled = true;
  try {
    const result = await apiRequest("/api/auth/profile", {
      method: "PATCH",
      body: JSON.stringify({ displayName, email, avatarData: draftAvatar || null })
    });
    const profile = normalizeProfile(result?.profile || { displayName, email, avatarData: draftAvatar });
    publishProfile(currentUsername(), profile);
    profileDirty = false;
    renderForm(profile);
    toastSuccess("Perfil atualizado");
  } catch (error) {
    toastError(error?.message === "avatar_too_large"
      ? "A foto é grande demais para salvar."
      : error?.message === "email_already_exists"
        ? "Esse e-mail já está em uso por outra conta."
        : error?.message === "invalid_email"
          ? "Informe um e-mail válido."
          : "Não foi possível salvar o perfil.");
  } finally {
    if (button) button.disabled = false;
  }
}

async function changePassword() {
  const currentPassword = document.getElementById("accountCurrentPassword")?.value || "";
  const newPassword = document.getElementById("accountNewPassword")?.value || "";
  const confirmPassword = document.getElementById("accountConfirmPassword")?.value || "";
  const button = document.getElementById("accountSavePasswordButton");
  if (!currentPassword || !newPassword || !confirmPassword) return toastError("Preencha os três campos de senha.");
  if (newPassword.length < 12) return toastError("A nova senha precisa ter pelo menos 12 caracteres.");
  if (newPassword !== confirmPassword) return toastError("A confirmação não corresponde à nova senha.");
  if (button) button.disabled = true;

  try {
    await apiRequest("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ username: currentUsername(), currentPassword, newPassword })
    });
    ["accountCurrentPassword", "accountNewPassword", "accountConfirmPassword"].forEach((id) => {
      const input = document.getElementById(id);
      if (input) input.value = "";
    });
    toastSuccess("Senha alterada. Entre novamente com a nova senha.");
    clearSession();
    window.dashboard?.setActiveScreen?.("dashboard");
    window.dashboard?.renderScreen?.();
  } catch (error) {
    const message = error?.message === "invalid_current_password"
      ? "A senha atual está incorreta."
      : error?.message === "password_too_short"
        ? "A nova senha precisa ter pelo menos 12 caracteres."
        : "Não foi possível alterar a senha.";
    toastError(message);
  } finally {
    if (button) button.disabled = false;
  }
}

function openRecoveryForm() {
  const form = document.getElementById("accountRecoveryForm");
  const result = document.getElementById("accountRecoveryResult");
  const password = document.getElementById("accountRecoveryPassword");
  if (result) result.hidden = true;
  if (form) form.hidden = false;
  if (password) { password.value = ""; password.focus(); }
}

function closeRecoveryForm() {
  const form = document.getElementById("accountRecoveryForm");
  if (form) form.hidden = true;
  const password = document.getElementById("accountRecoveryPassword");
  if (password) password.value = "";
}

async function copyRecoveryCode() {
  const code = document.getElementById("accountRecoveryCode")?.textContent || "";
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    toastSuccess("Código copiado");
  } catch {
    const field = document.createElement("textarea");
    field.value = code;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    try {
      document.execCommand("copy");
      toastSuccess("Código copiado");
    } catch {
      toastError("Não foi possível copiar o código");
    } finally {
      document.body.removeChild(field);
    }
  }
}

async function generateRecoveryCode() {
  const password = document.getElementById("accountRecoveryPassword")?.value || "";
  const button = document.getElementById("accountConfirmRecoveryButton");
  if (!password) return toastError("Informe sua senha atual para gerar o código.");
  if (button) button.disabled = true;

  try {
    const result = await apiRequest("/api/auth/recovery-code", {
      method: "POST",
      body: JSON.stringify({ username: currentUsername(), password })
    });
    const code = result?.recoveryCode;
    if (!code) return toastError("Não foi possível gerar o código.");

    const codeEl = document.getElementById("accountRecoveryCode");
    if (codeEl) codeEl.textContent = code;
    closeRecoveryForm();
    const panel = document.getElementById("accountRecoveryResult");
    if (panel) panel.hidden = false;

    const cached = getCachedAccountProfile();
    publishProfile(currentUsername(), { ...cached, hasRecoveryCode: true });
    renderRecoveryStatus({ ...cached, hasRecoveryCode: true });
    toastSuccess("Código de recuperação gerado");
  } catch (error) {
    const message = error?.message === "invalid_current_password"
      ? "A senha atual está incorreta."
      : "Não foi possível gerar o código de recuperação.";
    toastError(message);
  } finally {
    if (button) button.disabled = false;
  }
}

function finishRecovery() {
  const panel = document.getElementById("accountRecoveryResult");
  if (panel) panel.hidden = true;
  const codeEl = document.getElementById("accountRecoveryCode");
  if (codeEl) codeEl.textContent = "";
  renderRecoveryStatus({ ...getCachedAccountProfile(), hasRecoveryCode: true });
}

const ACCOUNT_SECTIONS = ["profile", "security", "platforms", "settings", "appearance"];
export function setAccountSection(section) {
  const next = ACCOUNT_SECTIONS.includes(section) ? section : "profile";
  const main = document.querySelector(".account-main");
  if (main) main.dataset.mobileSection = next;
  if (next === "platforms") {
    mountPlatformBuilder(document.getElementById("accountPlatformsSlot"));
  }
  document.querySelectorAll("[data-account-section]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.accountSection === next));
  });
  document.querySelectorAll("[data-mobile-account]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.mobileAccount === next));
  });
}

function bindEvents() {
  document.querySelectorAll("[data-account-section]").forEach((button) => {
    button.addEventListener("click", () => setAccountSection(button.dataset.accountSection));
  });
  document.getElementById("accountChoosePhotoButton")?.addEventListener("click", () => {
    document.getElementById("accountPhotoInput")?.click();
  });
  document.getElementById("accountPhotoInput")?.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      draftAvatar = await readOptimizedAvatar(file);
      profileDirty = true;
      renderPhoto({
        displayName: document.getElementById("accountDisplayNameInput")?.value || "",
        avatarData: draftAvatar
      });
    } catch (error) {
      toastError(error.message || "Não foi possível carregar a foto.");
    } finally {
      event.target.value = "";
    }
  });
  document.getElementById("accountRemovePhotoButton")?.addEventListener("click", () => {
    draftAvatar = "";
    profileDirty = true;
    renderPhoto({ displayName: document.getElementById("accountDisplayNameInput")?.value || "", avatarData: "" });
  });
  document.getElementById("accountDisplayNameInput")?.addEventListener("input", () => {
    profileDirty = true;
    renderPhoto({ displayName: document.getElementById("accountDisplayNameInput")?.value || "", avatarData: draftAvatar });
  });
  document.getElementById("accountSaveProfileButton")?.addEventListener("click", saveProfile);
  document.getElementById("accountFlexForm")?.addEventListener("submit", saveFlexCost);
  document.getElementById("accountSavePasswordButton")?.addEventListener("click", changePassword);
  document.getElementById("accountGenerateRecoveryButton")?.addEventListener("click", openRecoveryForm);
  document.getElementById("accountConfirmRecoveryButton")?.addEventListener("click", generateRecoveryCode);
  document.getElementById("accountCancelRecoveryButton")?.addEventListener("click", closeRecoveryForm);
  document.getElementById("accountCopyRecoveryButton")?.addEventListener("click", copyRecoveryCode);
  document.getElementById("accountDoneRecoveryButton")?.addEventListener("click", finishRecovery);
  document.getElementById("accountRecoveryPassword")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); generateRecoveryCode(); }
  });
  document.getElementById("accountBackButton")?.addEventListener("click", () => {
    window.dashboard?.setActiveScreen?.("dashboard");
    window.dashboard?.renderScreen?.();
  });
}

export function init() {
  const username = currentUsername();
  if (formUsername !== username) {
    formUsername = username;
    profileDirty = false;
  }
  const cached = getCachedAccountProfile(username);
  if (!profileDirty || !document.getElementById("accountDisplayNameInput")?.value) renderForm(cached);
  if (!bound) {
    bindEvents();
    bound = true;
  }
  setAccountSection(document.querySelector(".account-main")?.dataset.mobileSection || "profile");
  void loadAccountProfile().then((profile) => {
    if (username === currentUsername() && !profileDirty) renderForm(profile);
  });
}
