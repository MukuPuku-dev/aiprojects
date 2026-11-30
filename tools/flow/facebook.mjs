import { connect } from './flow-video.mjs';
import { buildGeminiCaption, createSocialPostService } from './social-service.mjs';

export const FACEBOOK_CREATE_URL = 'https://www.facebook.com/post/create';

export function createFacebookService(root, { generateCaption = captionFromGemini, upload = uploadToFacebook } = {}) {
  return createSocialPostService({
    root,
    platform: 'Facebook',
    recordFileName: 'facebook-posts.json',
    generateCaption,
    upload
  });
}

export async function captionFromGemini(context, project) {
  return buildGeminiCaption(context, project, 'Facebook');
}

/** Confirms that Facebook accepted the post or raises a descriptive error if submission failed. */
export async function confirmFacebookPost(page, caption = '', timeout = 60000) {
  const snippet = caption.replace(/\s+/g, ' ').trim().slice(0, 60);
  const startedAt = Date.now();
  const handle = await page.waitForFunction(({ snippet, startedAt }) => {
    const text = (document.body?.innerText || '').replace(/\s+/g, ' ');
    if (/couldn't upload|upload failed|something went wrong\. please try again|unable to post/i.test(text)) {
      return 'error';
    }
    if (/your post is being processed|post shared|your post has been shared|published|your reel is being processed|video is being processed|uploading your video|posting\.\.\./i.test(text)) {
      return 'submitted';
    }
    const path = location.pathname;
    if (path !== '/post/create' && !path.startsWith('/login') && !path.startsWith('/checkpoint')) {
      return 'submitted';
    }
    if (snippet && text.includes(snippet)) {
      const submitBtn = document.querySelector('[aria-label="Post"], [aria-label="Publish"]');
      if (!submitBtn && Date.now() - startedAt > 1500) return 'submitted';
    }
    return false;
  }, { snippet, startedAt }, { timeout });

  const state = await handle.jsonValue();
  await handle.dispose();
  if (state === 'error') {
    throw new Error('Facebook reported an error while submitting the post.');
  }
  if (state !== 'submitted') {
    throw new Error('Facebook did not confirm the post submission.');
  }
}

async function ensureFacebookComposer(page) {
  const dialog = page.locator('div[role="dialog"] [contenteditable="true"][role="textbox"], div[aria-label="Create post"], [contenteditable="true"][role="textbox"]').first();
  if (await dialog.isVisible().catch(() => false)) return;

  const openTrigger = page.locator([
    'div[role="button"]:has-text("What\'s on your mind")',
    'div[role="button"]:has-text("Create post")',
    '[aria-label*="Create a post" i]',
    '[aria-label*="What\'s on your mind" i]'
  ].join(', ')).first();

  if (await openTrigger.isVisible().catch(() => false)) {
    await openTrigger.click().catch(() => {});
    await page.waitForTimeout(1000);
  }
}

const ATTACHED_MEDIA_SELECTOR = [
  '[aria-label="Remove video"]',
  '[aria-label="Edit video"]',
  '[aria-label="Remove attachment"]',
  'img[alt*="Video thumbnail" i]',
  'text="Uploaded media"',
  '[aria-placeholder*="Describe your reel" i]',
  'textarea[placeholder*="Describe your reel" i]'
].join(', ');

async function isMediaAttached(page) {
  return page.locator(ATTACHED_MEDIA_SELECTOR).first().isVisible().catch(() => false);
}

export async function attachMediaToFacebook(page, file) {
  await ensureFacebookComposer(page);
  if (await isMediaAttached(page)) return;

  const fileSelector = '[role="dialog"] input[type="file"], div[aria-label="Create post"] input[type="file"], [role="main"] input[type="file"], input[type="file"][accept*="image"], input[type="file"][accept*="video"], input[type="file"]';
  const input = page.locator(fileSelector).first();
  await input.waitFor({ state: 'attached', timeout: 10000 }).catch(() => {});

  if (await input.count().catch(() => 0) > 0) {
    try {
      await input.setInputFiles(file, { timeout: 120000 });
    } catch (err) {
      if (!(await isMediaAttached(page))) {
        throw new Error(`Could not attach media at ${FACEBOOK_CREATE_URL}: ${err.message}`);
      }
    }
  } else {
    // Only open the Photo/video trigger when no file <input> is present yet, avoiding duplicate uploads.
    const trigger = page.locator([
      '[role="dialog"] [aria-label*="Photo/video" i]',
      '[role="dialog"] [aria-label*="Photo" i]',
      '[role="dialog"] [aria-label*="Add Photos/Videos" i]',
      '[aria-label*="Photo/video" i]',
      '[aria-label*="Add photo" i]',
      '[aria-label*="Add video" i]',
      '[role="button"]:has-text("Photo/video")',
      '[role="button"]:has-text("Add photos/videos")'
    ].join(', ')).first();
    let attachedViaChooser = false;
    if (await trigger.isVisible().catch(() => false)) {
      const chooserPromise = page.waitForEvent('filechooser', { timeout: 6000 }).catch(() => null);
      await trigger.click().catch(() => {});
      const chooser = await chooserPromise;
      if (chooser) {
        try {
          await chooser.setFiles(file, { timeout: 120000 });
        } catch (err) {
          if (!(await isMediaAttached(page))) {
            throw new Error(`Could not attach media via chooser at ${FACEBOOK_CREATE_URL}: ${err.message}`);
          }
        }
        attachedViaChooser = true;
      }
    }
    if (!attachedViaChooser) {
      try {
        await input.waitFor({ state: 'attached', timeout: 15000 });
        await input.setInputFiles(file, { timeout: 120000 });
      } catch {
        if (!(await isMediaAttached(page))) {
          throw new Error('Facebook post composer did not appear at https://www.facebook.com/post/create. Sign in to Facebook in the Flow Chrome window and retry.');
        }
      }
    }
  }

  await page.locator(`${ATTACHED_MEDIA_SELECTOR}, [contenteditable="true"][aria-label*="Describe your reel" i], [contenteditable="true"][aria-placeholder*="Describe your reel" i], textarea[placeholder*="Describe your reel" i]`)
    .first()
    .waitFor({ state: 'visible', timeout: 90000 })
    .catch(() => {});
  // Let Facebook finish swapping from Feed ("What's on your mind...") to Reel ("Describe your reel...") mode.
  await page.waitForTimeout(2000);

  if (await page.locator('[aria-label="Remove video"]').count().catch(() => 0) > 1) {
    await page.locator('[aria-label="Remove video"]').last().click().catch(() => {});
    await page.waitForTimeout(500);
  }
}

function locateCaptionEditor(page) {
  const reelEditor = page.locator([
    'textarea[placeholder*="Describe your reel" i]',
    'textarea[aria-label*="Describe your reel" i]',
    '[contenteditable="true"][aria-placeholder*="Describe your reel" i]',
    '[contenteditable="true"][aria-label*="Describe your reel" i]',
    '[contenteditable="true"][role="textbox"][aria-label*="Describe your reel" i]',
    '[contenteditable="true"][role="textbox"][aria-placeholder*="Describe your reel" i]'
  ].join(', ')).filter({ visible: true }).first();
  const fallbackEditor = page.locator([
    '[role="dialog"] [contenteditable="true"][role="textbox"]',
    '[role="dialog"] [contenteditable="true"]',
    'div[contenteditable="true"][data-lexical-editor="true"]',
    '[role="main"] [contenteditable="true"][role="textbox"]',
    '[contenteditable="true"][role="textbox"]',
    '[contenteditable="true"][aria-placeholder]',
    '[aria-placeholder*="mind" i]',
    '[aria-label*="Write something" i]',
    'textarea'
  ].join(', ')).filter({ visible: true }).first();
  return { reelEditor, fallbackEditor };
}

async function resolveVisibleCaptionEditor(page) {
  const { reelEditor, fallbackEditor } = locateCaptionEditor(page);
  if (await reelEditor.isVisible().catch(() => false)) return reelEditor;
  await fallbackEditor.waitFor({ state: 'visible', timeout: 30000 });
  if (await reelEditor.isVisible().catch(() => false)) return reelEditor;
  return fallbackEditor;
}

async function readEditorText(editor) {
  return editor.evaluate(el => {
    const raw = (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') ? (el.value || '') : (el.innerText || '');
    return raw.replace(/\s+/g, ' ').trim();
  }).catch(() => '');
}

async function writeEditorText(page, editor, caption) {
  const isTextarea = await editor.evaluate(el => el.tagName === 'TEXTAREA' || el.tagName === 'INPUT').catch(() => false);
  await editor.scrollIntoViewIfNeeded().catch(() => {});
  await editor.click();
  if (isTextarea) {
    await editor.fill(caption);
  } else {
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await page.keyboard.insertText(caption);
  }
}

export async function enterFacebookCaption(page, caption) {
  if (!caption || !caption.trim()) return;
  let editor = await resolveVisibleCaptionEditor(page);
  await writeEditorText(page, editor, caption);
  await page.waitForTimeout(600);

  editor = await resolveVisibleCaptionEditor(page);
  const entered = await readEditorText(editor);
  const expectedPrefix = caption.replace(/\s+/g, ' ').trim().slice(0, 30);
  if (expectedPrefix && !entered.includes(expectedPrefix)) {
    await writeEditorText(page, editor, caption);
    await page.waitForTimeout(400);
  }
  // Dismiss hashtag/mention autocomplete popups (e.g. #FirstLove dropdown) that can cover the Post button.
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(200);
  if (await page.locator('[role="listbox"]').first().isVisible().catch(() => false)) {
    await page.keyboard.press('Escape').catch(() => {});
    await page.locator('body').click({ position: { x: 10, y: 10 }, force: true }).catch(() => {});
  }
}

/** Ensures Facebook's "Add AI label" toggle is turned on when present in the composer. */
export async function enableFacebookAiLabel(page) {
  const toggleAiLabel = () => page.evaluate(() => {
    const isChecked = el => el.getAttribute('aria-checked') === 'true' || el.checked === true;
    const findRowToggle = () => {
      const direct = document.querySelector('[role="switch"][aria-label*="AI label" i], input[type="checkbox"][aria-label*="AI label" i]');
      if (direct) return direct;

      const labelEl = [...document.querySelectorAll('span, div, label, p')]
        .filter(el => el.children.length === 0 && /^add ai label$/i.test((el.textContent || '').trim()))
        .pop();
      if (!labelEl) return null;

      labelEl.scrollIntoView({ block: 'center', inline: 'nearest' });
      let container = labelEl.parentElement;
      for (let depth = 0; depth < 6 && container && container !== document.body; depth++) {
        const controls = container.querySelectorAll('[role="switch"], input[type="checkbox"]');
        if (controls.length === 1) return controls[0];
        if (controls.length > 1) break;
        container = container.parentElement;
      }
      return null;
    };

    const toggle = findRowToggle();
    if (!toggle) return 'not-found';
    toggle.scrollIntoView({ block: 'center', inline: 'nearest' });
    if (isChecked(toggle)) return 'already-on';
    toggle.click();
    return isChecked(toggle) ? 'turned-on' : 'clicked';
  }).catch(() => 'not-found');

  const first = await toggleAiLabel();
  if (first === 'clicked') {
    await page.waitForTimeout(250);
    await toggleAiLabel();
  }
}

async function submitFacebookPost(page, beforePost, caption = '') {
  const isButtonEnabled = locator => locator.evaluate(el => {
    const disabledAttr = el.getAttribute('aria-disabled');
    return !el.disabled && disabledAttr !== 'true' && !el.closest('[aria-disabled="true"]');
  }).catch(() => false);

  const postSelector = [
    '[aria-label="Post"]',
    '[aria-label="Publish"]',
    '[aria-label="Share now"]',
    '[role="dialog"] [role="button"]:text-is("Post")',
    '[role="dialog"] [role="button"]:text-is("Publish")',
    '[role="dialog"] button:text-is("Post")',
    '[role="dialog"] button:text-is("Publish")',
    '[role="main"] [role="button"]:text-is("Post")',
    '[role="main"] [role="button"]:text-is("Publish")',
    '[role="button"]:text-is("Post")',
    '[role="button"]:text-is("Publish")',
    '[role="button"]:text-is("Share now")',
    'button:text-is("Post")',
    'button:text-is("Publish")'
  ].join(', ');
  const nextSelector = [
    '[aria-label="Next"]',
    '[role="dialog"] [role="button"]:text-is("Next")',
    '[role="main"] [role="button"]:text-is("Next")',
    '[role="button"]:text-is("Next")',
    'button:text-is("Next")'
  ].join(', ');

  const deadline = Date.now() + 300000;
  let clickedNext = 0;

  while (Date.now() < deadline) {
    const postBtn = page.locator(postSelector).filter({ visible: true }).first();

    if (await postBtn.isVisible().catch(() => false) && await isButtonEnabled(postBtn)) {
      const expectedPrefix = caption.replace(/\s+/g, ' ').trim().slice(0, 30);
      if (expectedPrefix) {
        const visibleEditor = await resolveVisibleCaptionEditor(page).catch(() => null);
        const curText = visibleEditor ? await readEditorText(visibleEditor) : '';
        if (!curText.includes(expectedPrefix)) {
          await enterFacebookCaption(page, caption);
        }
      }
      if (await page.locator('[role="listbox"]').first().isVisible().catch(() => false)) {
        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(200);
      }
      await enableFacebookAiLabel(page);
      await postBtn.scrollIntoViewIfNeeded().catch(() => {});
      beforePost();
      await postBtn.click({ timeout: 15000 });
      return;
    }

    if (clickedNext < 3) {
      const nextBtn = page.locator(nextSelector).filter({ visible: true }).first();
      if (await nextBtn.isVisible().catch(() => false) && await isButtonEnabled(nextBtn)) {
        await nextBtn.click();
        clickedNext++;
        await page.waitForTimeout(800);
        continue;
      }
    }

    await page.waitForTimeout(1000);
  }
  throw new Error('Timed out waiting for Facebook Post button to become ready.');
}

export async function uploadToFacebook({ file, caption, beforePost }) {
  const browser = await connect(console.log);
  let page;
  try {
    const context = browser.contexts()[0];
    if (!context) throw new Error('Chrome has no browser profile.');
    page = await context.newPage();
    await page.goto(FACEBOOK_CREATE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

    const bodyText = await page.locator('body').innerText().catch(() => '');
    if (/log in to facebook|create new account/i.test(bodyText) && page.url().includes('/login')) {
      throw new Error('Not signed in to Facebook. Sign in at https://www.facebook.com in the Flow Chrome window and retry.');
    }

    await attachMediaToFacebook(page, file);
    await enterFacebookCaption(page, caption);
    await submitFacebookPost(page, beforePost, caption);
    await confirmFacebookPost(page, caption);
  } catch (error) {
    throw new Error(`Facebook browser: ${error.message}`);
  } finally {
    await browser.close().catch(error => console.error(`Could not disconnect Chrome: ${error.message}`));
  }
}
