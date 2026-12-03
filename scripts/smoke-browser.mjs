import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

export const fixtureModel = 'dshplus-smoke-model';
export const fixtureProvider = 'dshplus-smoke';
const firstPrompt = 'DSH Plus smoke original prompt';
const editedPrompt = 'DSH Plus smoke edited prompt';
const continuePrompt = 'DSH Plus smoke truncated prompt';
const stopPrompt = 'DSH Plus smoke stop prompt';
const leaveStoppedPrompt = 'DSH Plus smoke leave stopped prompt';
const toolContinuePrompt = 'DSH Plus smoke tool continue prompt';
const stoppedReply = 'Smoke model interrupted response';
const leaveStoppedReply = 'Smoke model interrupted before a new prompt';
const toolStoppedReply = 'Smoke model interrupted before tool continue';
const toolContinuedReply = 'Smoke model continued after tool call';
const savedReply = number => `Smoke model response ${number}`;
const partialReply = 'Smoke model truncated response';

export async function startFixtureModel() {
  let truncated = false;
  const interrupted = new Set();
  let replies = 0;
  let delayedStopReply = false;
  const server = createServer(async (request, response) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      const pathname = new URL(request.url, 'http://localhost').pathname;
      if (pathname !== '/v1/messages' || body.model !== fixtureModel) {
        response.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({
          error: { message: `Unexpected fixture request for ${pathname} (${body.model})` },
        }));
        return;
      }
      const messages = JSON.stringify(body.messages);
      const stopIdx = messages.lastIndexOf(stopPrompt);
      const toolIdx = messages.lastIndexOf(toolContinuePrompt);
      const leaveIdx = messages.lastIndexOf(leaveStoppedPrompt);
      const latestSpecial = Math.max(stopIdx, toolIdx, leaveIdx);
      const shouldTruncate = !truncated && messages.includes(continuePrompt);
      const stop = [stopPrompt, leaveStoppedPrompt, toolContinuePrompt].find(
        prompt => !interrupted.has(prompt) && messages.includes(prompt),
      );
      if (shouldTruncate) truncated = true;
      if (stop) interrupted.add(stop);
      if (!stop && latestSpecial === stopIdx && stopIdx >= 0 && !delayedStopReply) {
        delayedStopReply = true;
        await new Promise(resolve => setTimeout(resolve, 600));
      }
      const usage = { input_tokens: 1, output_tokens: 1 };
      const message = {
        id: 'msg_dshplus_smoke', type: 'message', role: 'assistant', model: fixtureModel,
        content: [], stop_reason: null, stop_sequence: null, usage,
      };
      const encode = event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
      if (!stop && latestSpecial === toolIdx && toolIdx >= 0 && !messages.slice(toolIdx).includes('tool_result')) {
        response.setHeader('content-type', 'text/event-stream');
        response.end([
          { type: 'message_start', message },
          { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'smoke_tool_1', name: 'Read', input: {} } },
          { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"file_path":"/tmp/missing"}' } },
          { type: 'content_block_stop', index: 0 },
          { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage },
          { type: 'message_stop' },
        ].map(encode).join(''));
        return;
      }
      const text = stop
        ? (stop === stopPrompt ? stoppedReply : stop === toolContinuePrompt ? toolStoppedReply : leaveStoppedReply)
        : shouldTruncate ? partialReply
          : latestSpecial === toolIdx && toolIdx >= 0 && !messages.slice(toolIdx).includes(toolContinuedReply)
            ? toolContinuedReply
            : savedReply(++replies);
      const delta = { stop_reason: shouldTruncate ? 'max_tokens' : 'end_turn', stop_sequence: null };
      if (!body.stream) {
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ ...message, ...delta, content: [{ type: 'text', text }] }));
        return;
      }
      const events = [
        { type: 'message_start', message },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta, usage },
        { type: 'message_stop' },
      ];
      response.setHeader('content-type', 'text/event-stream');
      if (stop) response.write(events.slice(0, 3).map(encode).join(''));
      else response.end(events.map(encode).join(''));
    } catch {
      response.writeHead(400).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}

async function send(page, text) {
  const input = page.locator('[contenteditable="true"]').first();
  await input.fill(text);
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
}

async function checkSearchSettings(page) {
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByText('Settings', { exact: true }).click();
  await page.getByText('DSH Plus', { exact: true }).first().click();
  const toggle = page.getByRole('switch', { name: `Native search for ${fixtureModel}` });
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute('aria-checked'), 'true');
  await toggle.click();
  await page.getByRole('switch', { name: `Native search for ${fixtureModel}`, checked: false }).waitFor();
  await toggle.click();
  await page.getByRole('switch', { name: `Native search for ${fixtureModel}`, checked: true }).waitFor();
}

async function checkSessionActions(page) {
  await send(page, firstPrompt);
  await page.getByText(savedReply(1), { exact: true }).waitFor();
  const original = page.locator('[data-session-edit-message]').filter({ hasText: firstPrompt });
  await original.hover();
  await original.getByRole('button', { name: 'Edit', exact: true }).click();
  const editor = page.getByTestId('session-edit-inline');
  await editor.getByRole('textbox', { name: 'Message' }).fill(editedPrompt);
  await editor.getByRole('button', { name: 'Regenerate' }).click();
  const edited = page.locator('[data-session-edit-message]').filter({ hasText: editedPrompt });
  await edited.waitFor();
  await page.getByText(savedReply(2), { exact: true }).waitFor();
  const stopped = page.locator('[data-chat-flow]').getByText('Stopped', { exact: true }).filter({ visible: true });
  await stopped.first().waitFor({ state: 'hidden' });
  await edited.hover();
  await edited.getByRole('button', { name: 'Retry', exact: true }).click();
  await page.getByText(savedReply(3), { exact: true }).waitFor();
  await stopped.first().waitFor({ state: 'hidden' });

  await send(page, continuePrompt);
  await page.getByText(partialReply, { exact: true }).waitFor();
  const resume = page.getByTestId('session-edit-resume');
  const sendButton = page.getByRole('button', { name: 'Send message', exact: true });
  await resume.waitFor();
  await sendButton.waitFor({ state: 'hidden' });
  await page.locator('[contenteditable="true"]').first().fill('Draft switches back to send');
  await resume.waitFor({ state: 'hidden' });
  await sendButton.waitFor({ state: 'visible' });
  assert.equal(await sendButton.isDisabled(), false);
  await page.locator('[contenteditable="true"]').first().fill('');
  await resume.waitFor({ state: 'visible' });
  await sendButton.waitFor({ state: 'hidden' });
  await resume.click();
  await page.getByText(savedReply(4), { exact: true }).waitFor();

  await send(page, stopPrompt);
  const partial = page.getByText(stoppedReply, { exact: true });
  await partial.waitFor();
  await page.getByRole('button', { name: 'Stop generating' }).click();
  await stopped.first().waitFor();
  await resume.waitFor({ state: 'visible' });
  await sendButton.waitFor({ state: 'hidden' });
  await resume.click();
  // Stopped hides right when Continue runs, even before the first resumed token arrives.
  await stopped.first().waitFor({ state: 'hidden' });
  await page.getByText(savedReply(5), { exact: true }).waitFor();
  await partial.waitFor();
  await stopped.first().waitFor({ state: 'hidden' });

  await page.reload();
  await page.getByText(savedReply(5), { exact: true }).waitFor();
  await partial.waitFor();
  await stopped.first().waitFor({ state: 'hidden' });

  await send(page, toolContinuePrompt);
  await page.getByText(toolStoppedReply, { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Stop generating' }).click();
  await stopped.first().waitFor();
  await resume.waitFor({ state: 'visible' });
  await resume.click();
  await page.getByText(toolContinuedReply, { exact: true }).waitFor();
  await stopped.first().waitFor({ state: 'hidden' });

  await send(page, leaveStoppedPrompt);
  await page.getByText(leaveStoppedReply, { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Stop generating' }).click();
  await stopped.first().waitFor();
  await send(page, 'DSH Plus smoke new prompt after stopping');
  await page.getByText(savedReply(6), { exact: true }).waitFor();
  await stopped.first().waitFor();
}

async function checkArchivedDeletion(page) {
  const selectedRow = page.getByRole('treeitem', { selected: true }).and(page.locator('[data-row-key^="session:"]'));
  const rowKey = await selectedRow.getAttribute('data-row-key');
  const sessionRow = page.locator(`[data-row-key=${JSON.stringify(rowKey)}]`);
  await sessionRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Archive session' }).click();
  await sessionRow.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'View options' }).click();
  await page.getByText('Archived only', { exact: true }).click();
  await sessionRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete permanently…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete archived session?' });
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await sessionRow.waitFor({ state: 'hidden' });
}

function cachedPlaywrightBrowsers() {
  const cacheDirs = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    join(homedir(), 'Library/Caches/ms-playwright'),
    join(homedir(), '.cache/ms-playwright'),
  ].filter(Boolean);
  const found = [];
  for (const dir of cacheDirs) {
    if (!existsSync(dir)) continue;
    const entries = readdirSync(dir)
      .filter(name => /^chromium(?:_headless_shell)?-\d+$/.test(name))
      .sort()
      .reverse();
    for (const entry of entries) {
      for (const rel of [
        'chrome-headless-shell-mac-arm64/chrome-headless-shell',
        'chrome-headless-shell-mac-x64/chrome-headless-shell',
        'chrome-headless-shell-linux/chrome-headless-shell',
        'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
        'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
        'chrome-linux/chrome',
      ]) {
        const candidate = join(dir, entry, rel);
        if (existsSync(candidate)) found.push(candidate);
      }
    }
  }
  return found;
}

function resolveSmokeBrowser() {
  const candidates = [
    process.env.DSH_SMOKE_BROWSER,
    process.env.DSH_SESSION_EDIT_BROWSER,
    chromium.executablePath(),
    ...cachedPlaywrightBrowsers(),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find(path => existsSync(path));
}

export async function verifyBrowser(url) {
  const executablePath = resolveSmokeBrowser();
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(10_000);
  await page.addLocatorHandler(page.getByText('Preview Notice', { exact: true }), async () => {
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
  });
  const runtimeErrors = [];
  page.on('pageerror', error => runtimeErrors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && /dshplus|slot entry crashed|is already declared/i.test(message.text())) {
      runtimeErrors.push(message.text());
    }
  });
  try {
    const { origin } = new URL(url);
    const response = await page.goto(url);
    assert.ok(response?.ok(), `Browser app returned HTTP ${response?.status()}`);
    await checkSearchSettings(page);
    await page.goto(origin);
    await checkSessionActions(page);
    await checkArchivedDeletion(page);
    assert.deepEqual(runtimeErrors, []);
  } catch (error) {
    const visibleText = await page.locator('body').innerText({ timeout: 1000 }).catch(() => '');
    const details = [error.message, ...runtimeErrors, visibleText.slice(-2200)].filter(Boolean).join('\n');
    throw new Error(`Browser smoke failed: ${details.replace(/https?:\/\/[^\s"']+/g, '[URL]')}`);
  } finally {
    await browser.close();
  }
}
