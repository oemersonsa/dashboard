import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { resetTestDb, cleanupTestDb } from "../setup/test-db.js";

let serverInfo;
let token;
const user = `resources_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const platform = {
  key: `test-${Date.now()}`,
  name: "Plataforma de teste",
  icon: "TST",
  color: "#378ADD",
  iconText: "#ffffff"
};

beforeAll(async () => {
  resetTestDb();
  const { startServer } = await import("../../src/server/index.js");
  serverInfo = await startServer({ port: 0, host: "127.0.0.1" });
  const response = await fetch(`${serverInfo.url}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: user, password: "senha-segura-1234" })
  });
  const data = await response.json();
  token = data.sessionToken;
  if (!token) throw new Error(`Falha ao criar usuário de teste: ${JSON.stringify(data)}`);
});

afterAll(async () => {
  const { stopServer } = await import("../../src/server/index.js");
  try {
    await stopServer();
    const { client } = await import("../../src/db/index.js");
    await client.close();
  } finally {
    await cleanupTestDb();
  }
});

async function request(path, { auth = true, ...options } = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (auth) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${serverInfo.url}${path}`, { ...options, headers });
  return { status: response.status, data: await response.json().catch(() => null) };
}

/* Lê o estado atual e grava a versão alterada, preservando o controle de concorrência. */
async function updateState(mutate) {
  const current = (await request("/api/state")).data.state;
  const next = structuredClone(current);
  mutate(next);
  return request("/api/state", {
    method: "POST",
    body: JSON.stringify({ state: next, expectedUpdatedAt: current.updatedAt })
  });
}

describe("API - recursos de negócio", () => {
  it("lista, salva e relê plataformas", async () => {
    const initial = await request("/api/state");
    expect(initial.status).toBe(200);
    expect(initial.data.state.platforms).toEqual([]);

    const saved = await updateState((state) => { state.platforms = [platform]; });
    expect(saved.status).toBe(200);
    expect(saved.data.state.platforms[0]).toMatchObject({ key: platform.key, name: platform.name });

    const listed = await request("/api/state");
    expect(listed.data.state.platforms).toHaveLength(1);
    expect(listed.data.state.platforms[0].key).toBe(platform.key);
  });

  it("salva vendas e mantém o histórico do período no estado", async () => {
    const month = "2026-Outubro";
    const saved = await updateState((state) => {
      state.platforms = [platform];
      state.db = { [month]: { days: [{ d: "03/10", [platform.key]: 850, [`orders_${platform.key}`]: 5 }], returns: {} } };
      state.currentMonth = month;
    });
    expect(saved.status).toBe(200);
    expect(saved.data.state.db[month].days[0][platform.key]).toBe(850);

    const listed = await request("/api/state");
    expect(listed.data.state.db[month].days[0][`orders_${platform.key}`]).toBe(5);
  });

  it("salva e devolve devoluções do período", async () => {
    const month = "2026-Outubro";
    const saved = await updateState((state) => {
      state.db[month].returns = { [platform.key]: 125.5 };
    });
    expect(saved.status).toBe(200);
    expect(saved.data.state.db[month].returns[platform.key]).toBe(125.5);

    const listed = await request("/api/state");
    expect(listed.data.state.db[month].returns[platform.key]).toBe(125.5);
  });

  it("cria e remove um mês pelo estado", async () => {
    const month = "2026-Novembro";
    const saved = await updateState((state) => {
      state.db[month] = { days: [{ d: "01/11", [platform.key]: 300 }], returns: { [platform.key]: 20 } };
    });
    expect(saved.status).toBe(200);

    const state = await request("/api/state");
    expect(state.data.state.db[month].days[0][platform.key]).toBe(300);

    const current = state.data.state;
    const removed = await request("/api/state", {
      method: "PATCH",
      body: JSON.stringify({ expectedUpdatedAt: current.updatedAt, changes: { months: { [month]: null } } })
    });
    expect(removed.status).toBe(200);
    const afterRemove = await request("/api/state");
    expect(afterRemove.data.state.db[month]).toBeUndefined();
  });

  it("salva as configurações do período e da precificação", async () => {
    const pricing = { targetMargin: 25, profiles: { [platform.key]: { commissionRate: 11 } } };
    const saved = await updateState((state) => {
      state.currentMonth = "2026-Outubro";
      state.currentScreen = "dashboard";
      state.pricing = pricing;
    });
    expect(saved.status).toBe(200);
    const state = await request("/api/state");
    expect(state.data.state).toMatchObject({ currentMonth: "2026-Outubro", pricing });
  });

  it("persiste metas dentro do estado de negócio", async () => {
    const month = "2026-Outubro";
    const current = (await request("/api/state")).data.state;
    const saved = await request("/api/state", {
      method: "POST",
      body: JSON.stringify({
        state: {
          platforms: [platform],
          db: {},
          goals: { [month]: { target: 25000 } },
          currentMonth: month,
          currentScreen: "dashboard",
          activeTab: "overview"
        },
        expectedUpdatedAt: current.updatedAt
      })
    });
    expect(saved.status).toBe(200);
    expect(saved.data.state.goals[month].target).toBe(25000);
    const reread = await request("/api/state");
    expect(reread.data.state.goals[month].target).toBe(25000);
  });

  it("rejeita uma gravação feita sobre uma versão antiga", async () => {
    const initial = await request("/api/state");
    const body = { state: initial.data.state, expectedUpdatedAt: initial.data.state.updatedAt };
    const first = await request("/api/state", { method: "POST", body: JSON.stringify(body) });
    expect(first.status).toBe(200);
    const stale = await request("/api/state", { method: "POST", body: JSON.stringify(body) });
    expect(stale.status).toBe(409);
    expect(stale.data.error).toBe("state_conflict");
  });

  it("rejeita valor inválido sem modificar os dados", async () => {
    const before = await request("/api/state");
    const invalid = structuredClone(before.data.state);
    invalid.db = { "2026-Outubro": { days: [{ d: "03/10", [platform.key]: -10 }], returns: {} } };
    const saved = await request("/api/state", { method: "POST", body: JSON.stringify({ state: invalid }) });
    expect(saved.status).toBe(400);
    const after = await request("/api/state");
    expect(after.data.state).toEqual(before.data.state);
  });

  it("mantém os dados separados entre usuários", async () => {
    const other = await request("/api/auth/register", { auth: false, method: "POST", body: JSON.stringify({ username: `${user}_other`, password: "senha-segura-1234" }) });
    expect(other.status).toBe(200);
    const read = await request("/api/state", { auth: false, headers: { Authorization: `Bearer ${other.data.sessionToken}` } });
    expect(read.data.state.platforms).toEqual([]);
    expect(read.data.state.db).toEqual({});
  });

  it("exige autenticação no estado de negócio", async () => {
    for (const method of ["GET", "POST", "PATCH"]) {
      const response = await request("/api/state", { auth: false, method, body: method === "GET" ? undefined : "{}" });
      expect(response.status, method).toBe(401);
    }
  });

  it("não expõe mais as rotas de recursos descontinuadas", async () => {
    for (const path of ["/api/platforms", "/api/sales", "/api/returns", "/api/settings"]) {
      const response = await request(path);
      expect(response.status, path).toBe(404);
    }
    expect((await request("/api/month/2026-Outubro", { method: "POST", body: "{}" })).status).toBe(404);
    expect((await request("/api/dashboard/2026-Outubro")).status).toBe(404);
  });
});
