import { defineConfig, devices } from "@playwright/test";

const start = "http://localhost:4310";
const next = "http://localhost:4311";

/** The same journeys run on both example apps, as built for production. */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 20_000,
  expect: { timeout: 7_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { ...devices["Desktop Chrome"], trace: "retain-on-failure" },
  projects: [
    { name: "tanstack-start", use: { baseURL: start } },
    { name: "next", use: { baseURL: next } },
  ],
  webServer: [
    {
      command: "bun run preview -- --port 4310 --strictPort",
      cwd: "examples/tanstack-start",
      url: start,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "bun run start -- --port 4311",
      cwd: "examples/next",
      url: next,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
