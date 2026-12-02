import { randomUUID } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Session } from '@deepseek-ai/dsh-session';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { isOrdinaryHistory, planOperation, rewriteSeed } from './plan.js';
import { fail, SessionEditError } from './errors.js';

export function historyUpdatedFailure(error) {
  if (error?.code === 'session-edit/archived') {
    return new SessionEditError(
      'regeneration-archived',
      'The edited history was saved. Restore the archived session before regenerating it.',
      { historyUpdated: true },
      { cause: error },
    );
  }
  return new SessionEditError(
    'regeneration-failed',
    'The edited history was updated, but regeneration could not be confirmed. Open this session to check its state.',
    { historyUpdated: true },
    { cause: error },
  );
}

// The tested DSH runtime exposes its complete, ordered agent teardown as a
// labeled Cordis effect. Calling it drains the driver, closes the writer and
// unregisters the agent/session; disposing just agent.ctx would miss those steps.
function teardownFor(ctx, agent) {
  const label = 'agentLoop.lifecycle(' + agent.id + ')';
  try {
    const fibers = [ctx.root.fiber, ...[...ctx.registry.values()].flatMap(runtime => [...runtime.fibers])];
    const dispose = fibers.flatMap(fiber => [...fiber._disposables]).find(
      effect => typeof effect === 'function' && effect[Symbol.for('cordis.effect')]?.label === label,
    );
    if (dispose) return dispose;
  } catch {
    // A changed Cordis effect layout only makes history rewriting unavailable.
  }
  fail('unsupported-runtime', 'This agent runtime does not support history regeneration.');
}

function recordedInput(event) {
  if (event.type === 'command/run') return true;
  if (event.type === 'user/message') return ['user', 'retry'].includes(event.data.source?.kind);
  return event.type === 'agent/inbox/spliced' && event.data.inserted?.some(
    message => ['user', 'retry'].includes(message.source?.kind),
  );
}

function assertNoNewInput(events, observed, targetSeq) {
  // Carry forward settings and allow normal driver settlement. A newly
  // submitted prompt, queued prompt or command in the replaced suffix must
  // survive, even if it reused a sequence already present in our observation.
  if (events.some(event => event.seq > targetSeq && recordedInput(event) &&
      !isDeepStrictEqual(event, observed[event.seq]))) {
    fail('session-changed', 'New input arrived after the edit began. Refresh and try again.');
  }
}

export async function rewriteHistory(ctx, snapshot, command, now, defaultModel) {
  // rewriteSeed emits v4 events. Reading and native continuation do not rewrite
  // that representation, so a format change must not prevent plugin startup.
  if (snapshot.header.version !== 4) {
    fail('unsupported-format', 'History regeneration requires DSH session format v4.');
  }
  const persistence = ctx.sessionPersistence;
  const cache = ctx.get?.('sessionProjectionCache');
  if (
    persistence.name !== 'session-persistence-jsonl' ||
    typeof persistence.open !== 'function' ||
    typeof persistence.encodeMaterialization !== 'function' ||
    typeof persistence.locate !== 'function' ||
    (cache && typeof cache.table?.delete !== 'function')
  ) fail('unsupported-backend', 'History regeneration requires DSH JSONL session storage.');

  const { sessionId, eventSeq } = command;
  const identity = persistence.identity;
  const archived = () => ctx.workspaceRegistry.archivedSessionIds.includes(sessionId);
  const live = ctx.agents.get(sessionId);
  const dispose = live ? teardownFor(ctx, live) : undefined;
  let retired = false;
  let committed = false;
  let handle;
  let temporary;
  let failure;
  let result;
  try {
    if (live) {
      assertNoNewInput(live.session.snapshotEvents(), snapshot.events, eventSeq);
      if (live.status === 'running') {
        live.cancel({ kind: 'user' }, { keepInbox: true });
        await live.whenIdle();
        assertNoNewInput(live.session.snapshotEvents(), snapshot.events, eventSeq);
      }
      retired = true;
      await dispose();
    }
    handle = await persistence.open(sessionId, 'write');
    const { events } = await handle.read();
    const { header, inheritedEventCount } = handle;
    // DSH materializes the default delegation depth when it persists a live header.
    const observedHeader = { ...snapshot.header, delegationDepth: snapshot.header.delegationDepth ?? 0 };
    if (!isDeepStrictEqual(header, observedHeader) || inheritedEventCount !== snapshot.inheritedEventCount ||
        events[eventSeq]?.data?.id !== command.messageId) {
      fail('session-changed', 'The selected message changed. Reopen it and try again.');
    }
    assertNoNewInput(events, snapshot.events, eventSeq);
    const locked = {
      header, events, inheritedEventCount,
      archived: archived(),
      ordinary: isOrdinaryHistory(header, events, inheritedEventCount),
    };
    const plan = planOperation(command, locked, { defaultModel: defaultModel() });
    const target = events[eventSeq];
    const message = {
      ...target.data,
      id: createUserMessage({ content: plan.content, source: target.data.source }).id,
      content: plan.content,
    };
    const seed = rewriteSeed(locked, plan, message, now);
    result = { editedSeq: seed.editedSeq };
    Session.create(plan.sessionId, seed.events, handle.header, seed.inheritedEventCount, ctx.sessions.messageProjections);
    const location = persistence.locate(handle.header);
    if (location.kind !== 'jsonl' || !isAbsolute(location.path)) {
      fail('unsupported-backend', 'History regeneration requires local JSONL session storage.');
    }
    const bytes = await persistence.encodeMaterialization(handle.header, seed.inheritedEventCount, seed.events);
    temporary = location.path + '.session-edit-' + randomUUID() + '.tmp';
    const file = await open(temporary, 'wx', 0o600);
    try {
      await file.writeFile(bytes);
      await file.sync();
    } finally {
      await file.close();
    }
    // A projection checkpoint can have a higher watermark than the rewritten
    // log. Drop it after the old lifecycle's final writes have drained.
    await cache?.table.delete(sessionId);
    if (archived()) fail('archived', 'Restore this session to its workspace before regenerating it.');
    const currentLocation = persistence.locate(handle.header);
    if (ctx.sessionPersistence.identity !== identity || ctx.sessions.get(sessionId) ||
        currentLocation?.kind !== location.kind || currentLocation.path !== location.path) {
      fail('session-changed', 'The session or its storage changed before its history could be replaced.');
    }
    await rename(temporary, location.path);
    committed = true;
    temporary = undefined;
  } catch (error) {
    failure = error;
  } finally {
    if (temporary) await rm(temporary, { force: true }).catch(() => {});
    try { await handle?.close(); } catch (error) { failure ??= error; }
  }
  if (failure) {
    // A failed pre-commit attempt still has its original durable history.
    // Republish it so native clients do not remain in the removed state.
    if (retired && !committed) await ctx.sessionController.resolveAgent(sessionId).catch(() => {});
    throw committed ? historyUpdatedFailure(failure) : failure;
  }
  return result;
}
