const { test, expect } = require("@playwright/test");

const eventFixture = (overrides = {}) => ({
  id: 1,
  title: "Encontro da comunidade",
  description: "Uma noite para jogar e conversar.",
  starts_at: new Date(Date.now() + 60 * 60_000).toISOString(),
  ends_at: null,
  location: "Sala principal",
  capacity: 2,
  attendee_count: 0,
  attending: false,
  ...overrides,
});

test("membro confirma e cancela presença na agenda pública", async ({ page }) => {
  let attending = false;
  let attendeeCount = 0;
  await page.route("**/api/ticket/session", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ csrf: "e2e-csrf-token", user: { id: "12345678901234567", username: "Teste" } }),
  }));
  await page.route("**/api/community/events", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ events: [eventFixture({ attendee_count: attendeeCount, attending })] }),
  }));
  await page.route("**/api/community/events/1/rsvp", async (route) => {
    attending = !attending;
    attendeeCount += attending ? 1 : -1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ attending, count: attendeeCount }),
    });
  });

  await page.goto("/events");
  await expect(page.getByRole("heading", { name: "Encontro da comunidade" })).toBeVisible();
  await page.getByRole("button", { name: "Confirmar presença" }).click();
  await expect(page.getByText("Presença confirmada.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancelar presença" })).toBeVisible();
  await page.getByRole("button", { name: "Cancelar presença" }).click();
  await expect(page.getByText("Sua inscrição foi cancelada.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirmar presença" })).toBeVisible();
});

test("visitantes precisam entrar para confirmar presença", async ({ page }) => {
  await page.route("**/api/ticket/session", (route) => route.fulfill({
    status: 401,
    contentType: "application/json",
    body: JSON.stringify({ error: "Entre com o Discord." }),
  }));
  await page.route("**/api/community/events", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ events: [eventFixture()] }),
  }));

  await page.goto("/events");
  await expect(page.getByRole("link", { name: "Entrar com Discord" })).toHaveAttribute("href", /next=%2Fevents/);
  await expect(page.getByRole("link", { name: "Entrar para confirmar" })).toBeVisible();
});

test("membro não pode se inscrever em um evento sem vagas", async ({ page }) => {
  await page.route("**/api/ticket/session", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ csrf: "e2e-csrf-token", user: { id: "12345678901234567", username: "Teste" } }),
  }));
  await page.route("**/api/community/events", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ events: [eventFixture({ capacity: 2, attendee_count: 2 })] }),
  }));

  await page.goto("/events");
  await expect(page.getByRole("button", { name: "Vagas preenchidas" })).toBeDisabled();
});
