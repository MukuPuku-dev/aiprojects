import { SELECTORS as S } from './selectors.mjs';

const HOME_URL = 'https://flow.google.com/';

// Keeps the account prefix (e.g. /u/1/) so the home page stays on the active Google account.
function homeUrl(current) {
  return current.match(/^https:\/\/flow\.google\.com\/(u\/\d+\/)?/)?.[0] ?? HOME_URL;
}

async function headingMatches(page, name) {
  if (!name) return false;
  return page.evaluate(
    n => {
      if (!location.pathname.includes('/project/')) return false;
      if (!document.querySelector('flow-prompt-box, flow-agent-panel, flow-project-page')) return false;
      const heading = document.querySelector('.header-title-heading')?.textContent?.trim();
      const editable = document.querySelector('flow-editable-text input')?.value?.trim();
      return heading === n || editable === n;
    },
    name
  ).catch(() => false);
}

async function ensureProjectsTabOpen(page) {
  const newBtn = page.getByRole('button', { name: S.newProjectButton }).first();
  const projectsTab = page.getByRole('tab', { name: S.projectsTab }).first();
  await Promise.any([
    newBtn.waitFor({ state: 'visible', timeout: 30000 }),
    projectsTab.waitFor({ state: 'visible', timeout: 30000 })
  ]);
  if (await projectsTab.isVisible().catch(() => false)) {
    const selected = await projectsTab.getAttribute('aria-selected').catch(() => null);
    if (selected !== 'true' && !(await newBtn.isVisible().catch(() => false))) {
      await projectsTab.click();
    }
  }
  await newBtn.waitFor({ state: 'visible', timeout: 30000 });
}

async function findProjectLink(page, name) {
  const cards = page.locator(S.projectCard);
  const count = await cards.count();
  for (let i = 0; i < count; i++) {
    const title = (await cards.nth(i).locator(S.projectTitle).first().textContent()).trim();
    if (title === name) return cards.nth(i).locator(S.projectLink).first();
  }
  const byAria = page.locator(`a[href*="/project/"][aria-label=${JSON.stringify(`Open project: ${name}`)}]`).first();
  if (await byAria.isVisible().catch(() => false)) return byAria;
  return null;
}

async function createProject(page, name) {
  await page.getByRole('button', { name: S.newProjectButton }).first().click();
  await page.waitForURL(/\/project\//, { timeout: 30000 });
  const input = page.locator(S.projectTitleInput).first();
  await input.waitFor({ state: 'visible', timeout: 15000 });
  await input.fill(name);
  const actual = (await input.inputValue()).trim() || name;
  await input.press('Enter');
  return actual;
}

/**
 * Makes sure the active Flow account is on a project named `name`.
 * Opens the existing project with that name, or creates one and renames it.
 */
export async function ensureFlowProject(page, name, { log = console.log } = {}) {
  if (await headingMatches(page, name)) return;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    await page.goto(homeUrl(page.url()), { waitUntil: 'domcontentloaded' });
    await ensureProjectsTabOpen(page);
    await page.locator(S.projectCard).first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});

    let expectedHeading = name;
    const link = await findProjectLink(page, name);
    if (link) {
      log(`Opening Flow project "${name}".`);
      await link.click();
    } else {
      log(`Creating Flow project "${name}".`);
      expectedHeading = await createProject(page, name);
    }

    const opened = await page.waitForFunction(
      n => {
        if (!location.pathname.includes('/project/')) return false;
        if (!document.querySelector('flow-prompt-box, flow-agent-panel, flow-project-page')) return false;
        const heading = document.querySelector('.header-title-heading')?.textContent?.trim();
        const editable = document.querySelector('flow-editable-text input')?.value?.trim();
        return heading === n || editable === n;
      },
      expectedHeading,
      { timeout: 30000 }
    ).then(() => true, () => false);

    if (opened) return;
    if (attempt < 2) {
      log(`Flow bounced back to ${page.url()} while opening "${expectedHeading}". Retrying...`);
    } else {
      throw new Error(`Flow did not open the project "${expectedHeading}" (stuck on ${page.url()}).`);
    }
  }
}
