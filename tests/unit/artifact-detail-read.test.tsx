/** @jest-environment jsdom */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ArtifactsPage from "@/app/results/artifacts/page";
import { apiQueryKey } from "@/hooks/useApiResource";
import { jsonResponse } from "../helpers/fetch-map";
import { pendingLookup } from "../helpers/mission-async-deferred";

jest.mock("next/link", () => require("../helpers/mocks").nextLinkMock());
jest.mock("next/navigation", () => ({
  usePathname: () => "/results/artifacts",
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), prefetch: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const summaries = ["first", "second"].map(id => ({
  id,
  name: `Synthetic ${id} proof`,
  sourceKind: "manual",
  mimeType: "text/plain",
  sizeBytes: 31,
  createdAt: "2026-12-07T12:00:00Z",
}));
const [first, second] = summaries;
const firstBody = "Synthetic first proof.\nNo work ran.";
const secondBody = "Synthetic second proof.\nNo work ran.";
const savedListPath = "/api/artifacts?kind=manual";
const firstPath = "/api/artifacts/first";
const secondPath = "/api/artifacts/second";
const privateError = "Internal fixture detail that must stay out of the sheet.";
const ready = (summary: typeof first, content: string) =>
  jsonResponse({ data: { artifact: { ...summary, content } } });

let client: QueryClient;
let savedFetch: typeof fetch;

beforeEach(() => {
  savedFetch = globalThis.fetch;
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});

afterEach(() => {
  cleanup();
  client.clear();
  globalThis.fetch = savedFetch;
});

async function openSavedArtifacts(readDetail: (url: string) => Response | Promise<Response>) {
  const fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if ((init?.method ?? "GET") !== "GET") throw new Error("The fixture permits reads only.");
    if (url === "/api/artifacts" || url === savedListPath) {
      return jsonResponse({ data: { artifacts: summaries } });
    }
    if (url === firstPath || url === secondPath) return readDetail(url);
    throw new Error("Unexpected fixture read.");
  });
  globalThis.fetch = fetchMock;
  render(<QueryClientProvider client={client}><ArtifactsPage /></QueryClientProvider>);
  await screen.findByRole("button", { name: /Synthetic first proof/ });
  fireEvent.click(screen.getByRole("button", { name: "Artifact kind" }));
  fireEvent.click(screen.getByRole("option", { name: "Saved" }));
  await waitFor(() => expect(fetchMock.mock.calls.map(([url]) => url)).toContain(savedListPath));
  fireEvent.click(await screen.findByRole("button", { name: /Synthetic first proof/ }));
  return fetchMock;
}

it("shows loading during the selected read and then the exact proof", async () => {
  const pending = pendingLookup<Response>();
  await openSavedArtifacts(() => pending.promise);
  const sheet = within(screen.getByRole("dialog"));
  expect(sheet.getByText("Loading…")).toBeVisible();
  await act(async () => { pending.complete(ready(first, firstBody)); });
  expect((await sheet.findByText(/Synthetic first proof\./)).textContent).toBe(firstBody);
  expect(sheet.queryByText("Loading…")).not.toBeInTheDocument();
  expect(sheet.getByRole("button", { name: /Download/ })).toBeVisible();
});

it("reports a missing proof without showing internal error text or Retry", async () => {
  await openSavedArtifacts(() => jsonResponse({ error: privateError }, 404));
  const sheet = within(screen.getByRole("dialog"));
  expect(await sheet.findByRole("alert")).toHaveTextContent("Artifact unavailable.");
  expect(sheet.queryByText(privateError)).not.toBeInTheDocument();
  expect(sheet.queryByText("Loading…")).not.toBeInTheDocument();
  expect(sheet.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
});

it("retries a transient detail failure by GET for the same artifact with Saved selected", async () => {
  const retry = pendingLookup<Response>();
  let reads = 0;
  const fetchMock = await openSavedArtifacts(() => {
    reads += 1;
    return reads === 1 ? jsonResponse({ error: privateError }, 503) : retry.promise;
  });
  const sheet = within(screen.getByRole("dialog"));
  expect(await sheet.findByRole("alert")).toHaveTextContent("Could not load this artifact.");
  expect(sheet.queryByText(privateError)).not.toBeInTheDocument();
  expect(sheet.queryByText("Loading…")).not.toBeInTheDocument();
  fireEvent.click(sheet.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(sheet.getByText("Loading…")).toBeVisible());
  await act(async () => { retry.complete(ready(first, firstBody)); });
  expect((await sheet.findByText(/Synthetic first proof\./)).textContent).toBe(firstBody);
  expect(sheet.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Artifact kind" })).toHaveTextContent("Saved");
  expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"]))
    .toEqual([["/api/artifacts", "GET"], [savedListPath, "GET"], [firstPath, "GET"], [firstPath, "GET"]]);
});

it("keeps an older delayed response out of the newly selected proof sheet", async () => {
  const pendingFirst = pendingLookup<Response>();
  const pendingSecond = pendingLookup<Response>();
  const fetchMock = await openSavedArtifacts(url => url === firstPath ? pendingFirst.promise : pendingSecond.promise);
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close panel" }));
  fireEvent.click(screen.getByRole("button", { name: /Synthetic second proof/ }));
  await waitFor(() => expect(fetchMock.mock.calls.map(([url]) => url)).toContain(secondPath));
  await act(async () => { pendingFirst.complete(ready(first, firstBody)); });
  await waitFor(() => expect(client.getQueryState(apiQueryKey(firstPath))?.status).toBe("success"));
  const sheet = within(screen.getByRole("dialog"));
  expect(sheet.getByText("Loading…")).toBeVisible();
  expect(sheet.queryByText(/Synthetic first proof\./)).not.toBeInTheDocument();
  await act(async () => { pendingSecond.complete(ready(second, secondBody)); });
  expect((await sheet.findByText(/Synthetic second proof\./)).textContent).toBe(secondBody);
});

it("does not display content or actions for a response with the wrong artifact ID", async () => {
  await openSavedArtifacts(() => ready(second, secondBody));
  const sheet = within(screen.getByRole("dialog"));
  expect(await sheet.findByRole("alert")).toHaveTextContent("Could not load this artifact.");
  expect(sheet.queryByText(/Synthetic second proof\./)).not.toBeInTheDocument();
  expect(sheet.queryByRole("button", { name: /Download|Delete/ })).not.toBeInTheDocument();
});
