/** @jest-environment node */

import { NextRequest } from "next/server";

const mockSync = jest.fn();
const mockReconcile = jest.fn();
const mockSeed = jest.fn();
const mockLeaseWrite = jest.fn();
const mockModuleReconcile = jest.fn();
const mockModuleSources = jest.fn(() => []);
const artifact = { id: "fixture-1", name: "Synthetic preview", content: "Synthetic evidence only." };

function mockSource(name: string) {
  return class {
    readonly name = name;
    sync() { return mockSync(name); }
  };
}

jest.mock("@/lib/sync/sources/SessionSync", () => ({ SessionSync: mockSource("sessions") }));
jest.mock("@/lib/sync/sources/EnvSync", () => ({ EnvSync: mockSource("env") }));
jest.mock("@/lib/sync/sources/LogSync", () => ({ LogSync: mockSource("logs") }));
jest.mock("@/lib/sync/sources/ProcessSync", () => ({ ProcessSync: mockSource("processes") }));
jest.mock("@/lib/sync/sources/MemorySync", () => ({ MemorySync: mockSource("memory") }));
jest.mock("@/lib/sync/sources/MissionQueueSync", () => ({ MissionQueueSync: mockSource("mission-queue") }));
jest.mock("@/lib/orchestration/RunSync", () => ({ RunSync: mockSource("runs") }));
jest.mock("@/lib/orchestration/scheduler/tick", () => ({ ScheduleTickSource: mockSource("schedule") }));
jest.mock("@/lib/composer/scheduler/composer-tick", () => ({ ComposerTickSource: mockSource("composer") }));
jest.mock("@/lib/orchestration/run-reconcile", () => ({ reconcileRunsOnBoot: () => mockReconcile() }));
jest.mock("@/lib/composer/seed", () => ({ ensureDefaultComposerWorkflows: () => mockSeed() }));
jest.mock("@/lib/modules/server", () => ({
  SERVER_MODULES: [{ id: "fixture", reconcileOnBoot: mockModuleReconcile, syncSources: mockModuleSources }],
}));
jest.mock("@/lib/system/system-repository", () => ({
  getSystemStat: () => null, upsertMetaValue: mockLeaseWrite,
}));
jest.mock("@/lib/logs/server-log", () => ({ serverLog: jest.fn() }));
jest.mock("@/lib/skills/skills-repository", () => ({ countSkills: () => 0 }));
jest.mock("@/lib/sessions/session-repository", () => ({ listSessions: () => ({ total: 0 }) }));
jest.mock("@/lib/runs/artifacts-repository", () => ({ getArtifact: () => artifact }));
jest.mock("@/lib/analytics/record-event", () => ({ recordEvent: jest.fn() }));
jest.mock("@/lib/db", () => { throw new Error("This fixture must not open the database."); });

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function loadOwners(mode?: string, readOnly?: string) {
  const env = { ...process.env };
  delete env.PS_BACKGROUND_WORK;
  delete env.PS_READ_ONLY;
  if (mode !== undefined) env.PS_BACKGROUND_WORK = mode;
  if (readOnly !== undefined) env.PS_READ_ONLY = readOnly;
  jest.replaceProperty(process, "env", env);

  const { SyncScheduler } = await import("@/lib/sync/SyncScheduler");
  const start = jest.spyOn(SyncScheduler.prototype, "start").mockImplementation(() => {});
  const sync = await import("@/lib/sync");
  const { ensureBackgroundScheduler } = await import("@/lib/orchestration/scheduler/BackgroundScheduler");
  return { start, sync, ensureBackgroundScheduler };
}

function expectNoWork() {
  expect(mockSync).not.toHaveBeenCalled();
  expect(mockReconcile).not.toHaveBeenCalled();
  expect(mockModuleReconcile).not.toHaveBeenCalled();
  expect(mockModuleSources).not.toHaveBeenCalled();
  expect(mockSeed).not.toHaveBeenCalled();
  expect(mockLeaseWrite).not.toHaveBeenCalled();
}

it("holds both cold boot owners and lazy status refresh while still returning a manual artifact", async () => {
  const { start, sync, ensureBackgroundScheduler } = await loadOwners("off", "1");
  sync.ensureSyncLayer();
  const scheduler = ensureBackgroundScheduler();

  const { GET: getStatus } = await import("@/app/api/status/route");
  const status = await getStatus();
  expect(status.status).toBe(200);
  expect(sync.getSyncScheduler().getSourceNames()).toEqual([]);
  expect(sync.getSyncScheduler().isRunning).toBe(false);
  expect(scheduler.isOwner()).toBe(false);

  const { GET: getArtifact } = await import("@/app/api/artifacts/[id]/route");
  const response = await getArtifact(new NextRequest("https://fixture.invalid/api/artifacts/fixture-1"), {
    params: Promise.resolve({ id: "fixture-1" }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ data: { artifact } });

  await expect(sync.runFullSync()).rejects.toThrow("Managed background sync is disabled.");
  await expect(sync.getSyncScheduler().runOne("mission-queue")).resolves.toMatchObject({
    success: false, syncedCount: 0,
  });
  expect(start).not.toHaveBeenCalled();
  expectNoWork();
});

it.each([undefined, "1"])("retains normal ownership without the explicit opt-out (PS_READ_ONLY=%s)", async readOnly => {
  const { start, sync, ensureBackgroundScheduler } = await loadOwners(undefined, readOnly);
  sync.ensureSyncLayer();
  sync.ensureSyncLayer();
  ensureBackgroundScheduler();
  ensureBackgroundScheduler();

  expect(start).toHaveBeenCalledTimes(2);
  expect(sync.getSyncScheduler().getSourceNames()).toContain("mission-queue");
  expect(mockReconcile).toHaveBeenCalledTimes(1);
  expect(mockModuleReconcile).toHaveBeenCalledTimes(1);
  expect(mockSeed).toHaveBeenCalledTimes(1);
  expect(mockSync).not.toHaveBeenCalled();
});

it.each([
  ["off", undefined],
  ["off", "0"],
  ["", "1"],
  ["unexpected", "1"],
])("rejects an invalid boot profile (mode=%s, read-only=%s)", async (mode, readOnly) => {
  const { start, sync, ensureBackgroundScheduler } = await loadOwners(mode, readOnly);
  const expected = "PS_BACKGROUND_WORK must be unset or set to off with PS_READ_ONLY=1.";
  expect(() => sync.ensureSyncLayer()).toThrow(expected);
  expect(ensureBackgroundScheduler).toThrow(expected);
  await expect(sync.runFullSync()).rejects.toThrow(expected);
  expect(start).not.toHaveBeenCalled();
  expectNoWork();
});
