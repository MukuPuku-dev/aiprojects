import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  computeCheckinStats,
  getAgentRouterPublicState,
  getCurrentUtcDate,
  isNewUtcDay,
  markLoggedInTodayManually,
  readAgentRouterState,
  resetTodayCheckin,
  updateAgentRouterSettings,
} from './agent-router-service.mjs';

function mkTmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'agent-router-test-'));
}

test('UTC date rollover detects new UTC day accurately', () => {
  const beforeMidnight = new Date('2026-12-13T23:59:59.000Z');
  const afterMidnight = new Date('2026-12-14T00:00:01.000Z');
  assert.equal(getCurrentUtcDate(beforeMidnight), '2026-12-13');
  assert.equal(getCurrentUtcDate(afterMidnight), '2026-12-14');

  const state = { lastLoginUtcDate: '2026-12-13' };
  assert.equal(isNewUtcDay(state, beforeMidnight), false);
  assert.equal(isNewUtcDay(state, afterMidnight), true);
  assert.equal(isNewUtcDay({ lastLoginUtcDate: null }, beforeMidnight), true);
});

test('local state persistence, manual mark, reset, and settings update', () => {
  const root = mkTmpRoot();
  try {
    const day1 = new Date('2026-12-12T10:00:00.000Z');
    const day2 = new Date('2026-12-13T04:00:00.000Z');

    // Fresh state needs check-in
    const init = getAgentRouterPublicState(root, day1);
    assert.equal(init.loggedInToday, false);
    assert.equal(init.needsCheckinToday, true);
    assert.equal(init.settings.autoCheckOnStart, true);
    assert.equal(init.settings.forceFreshLogin, true);

    // Mark day 1 logged in
    const afterDay1 = markLoggedInTodayManually(root, { account: 'github_723181', note: 'Day 1 ok' }, day1);
    assert.equal(afterDay1.loggedInToday, true);
    assert.equal(afterDay1.lastLoginUtcDate, '2026-12-12');
    assert.equal(afterDay1.lastAccount, 'github_723181');
    assert.equal(afterDay1.stats.totalDays, 1);
    assert.equal(afterDay1.stats.totalEstimatedUsd, 25);
    assert.equal(afterDay1.stats.streak, 1);

    // On day 2 (new UTC day), loggedInToday becomes false automatically
    const startOfDay2 = getAgentRouterPublicState(root, day2);
    assert.equal(startOfDay2.loggedInToday, false);
    assert.equal(startOfDay2.needsCheckinToday, true);
    assert.equal(startOfDay2.stats.streak, 1); // yesterday still keeps streak alive

    // Mark day 2 logged in
    const afterDay2 = markLoggedInTodayManually(root, { note: 'Day 2 ok' }, day2);
    assert.equal(afterDay2.loggedInToday, true);
    assert.equal(afterDay2.stats.totalDays, 2);
    assert.equal(afterDay2.stats.totalEstimatedUsd, 50);
    assert.equal(afterDay2.stats.streak, 2);

    // Reset day 2 rolls back lastLoginUtcDate to day 1
    const afterReset = resetTodayCheckin(root, day2);
    assert.equal(afterReset.loggedInToday, false);
    assert.equal(afterReset.lastLoginUtcDate, '2026-12-12');
    assert.equal(afterReset.stats.totalDays, 1);

    // Settings update persists
    const updated = updateAgentRouterSettings(root, { forceFreshLogin: false, closeTabAfterLogin: true });
    assert.equal(updated.settings.forceFreshLogin, false);
    assert.equal(updated.settings.closeTabAfterLogin, true);
    const reloaded = readAgentRouterState(root);
    assert.equal(reloaded.settings.forceFreshLogin, false);
    assert.equal(reloaded.settings.closeTabAfterLogin, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('computeCheckinStats deduplicates multiple logins on the same UTC day', () => {
  const history = [
    { utcDate: '2026-12-13', status: 'ok' },
    { utcDate: '2026-12-13', status: 'ok' },
    { utcDate: '2026-12-12', status: 'error' },
    { utcDate: '2026-12-11', status: 'ok' },
  ];
  const stats = computeCheckinStats(history, 25, new Date('2026-12-13T12:00:00.000Z'));
  assert.equal(stats.totalDays, 2);
  assert.equal(stats.totalEstimatedUsd, 50);
  assert.equal(stats.streak, 1);
});
