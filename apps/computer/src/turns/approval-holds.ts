/** @file Keep an original tool request open while its user decides whether to approve it. */

const APPROVAL_WAIT_LIMIT_MS = 15 * 60_000;
const STOPPED = 'This turn was stopped. Nothing was sent.';
interface Hold {
  approvalId: string;
  thread: string;
  send(): Promise<void | 'retained'>;
  retry(): Promise<void | 'retained'>;
  answer(text: string): void;
}
interface Group {
  expiresAt: number;
  first: Hold;
  followers: Hold[];
  timer: NodeJS.Timeout;
  sending: boolean;
  attempted: boolean;
  retained: boolean;
  retried: boolean;
  finishing: boolean;
  ended: boolean;
}
interface ApprovalDriver {
  waiting(thread: string, approvalId: string): boolean;
  renew(thread: string): Promise<void>;
}

/** Manage pending approvals and their original responses across reconnections. */
export function approvalHolds(driver: ApprovalDriver, limit = APPROVAL_WAIT_LIMIT_MS) {
  const groups = new Map<string, Group>();
  let supported = false;
  let stopped = false;

  /** Send a tool outcome to the waiting caller. */
  function answer(group: Group, text: string) {
    group.first.answer(text);
    for (const follower of group.followers) follower.answer(text);
    group.followers = [];
  }

  /** Finish all requests waiting on the same approval. */
  function end(group: Group, text: string) {
    group.ended = true;
    clearTimeout(group.timer);
    const reply = group.attempted
      ? 'The tool may have received this action. OpenCrane will not send it again.' : text;
    answer(group, reply);
  }

  /** Apply the decision to the held call that still owns it. */
  async function settle(approvalId: string, state: string) {
    const group = groups.get(approvalId);
    if (!group || group.ended) return;
    if (state === 'retry') {
      await retry(group);
      return;
    }
    if (group.finishing) return;
    // Claim the wake before renewal. Reconnects and duplicate signals cannot send twice.
    group.finishing = true;
    try {
      await driver.renew(group.first.thread);
      if (group.ended || !supported) return;
      if (state === 'approved') {
        group.sending = true;
        group.attempted = true;
        const outcome = await group.first.send();
        if (outcome === 'retained' && !group.ended) {
          // Keep the original native response open. A later retry needs separate authority.
          group.sending = false;
          group.retained = true;
          // Start a new server watch after the first approval wake was removed.
          if (!driver.waiting(group.first.thread, group.first.approvalId)) {
            end(group, STOPPED);
            return;
          }
          for (const follower of group.followers) {
            follower.answer('This action was already answered. OpenCrane will not send it again.');
          }
          group.followers = [];
          return;
        }
        for (const follower of group.followers) {
          follower.answer('This action was already answered. OpenCrane will not send it again.');
        }
        group.followers = [];
      } else {
        answer(group, refusalMessage(state));
      }
    } catch {
      if (!group.ended) answer(group, 'The turn could not get a new pass. Nothing was sent.');
    }
    group.ended = true;
    clearTimeout(group.timer);
  }

  /** Retry only an eligible request whose original bytes are still held. */
  async function retry(group: Group) {
    if (!group.retained || group.retried || !supported || stopped ||
        Date.now() >= group.expiresAt) return;
    // Claim the saved decision before renewal so duplicate tabs and wakes share this attempt.
    group.retried = true;
    try {
      await driver.renew(group.first.thread);
      if (group.ended || !supported || stopped || Date.now() >= group.expiresAt) return;
      group.sending = true;
      await group.first.retry();
    } catch {
      if (!group.ended) {
        group.first.answer('The turn could not get a new pass. Nothing was sent again.');
      }
    } finally {
      group.ended = true;
      clearTimeout(group.timer);
    }
  }

  /** Attach a tool request to a bounded approval wait. */
  function add(hold: Hold) {
    if (stopped) {
      hold.answer(STOPPED);
      return;
    }
    if (!supported) {
      hold.answer('This server cannot wait for approval. Nothing was sent.');
      return;
    }
    const previous = groups.get(hold.approvalId);
    if (previous) {
      if (previous.first.thread !== hold.thread || previous.ended || previous.finishing) {
        hold.answer('This action was already answered. Nothing was sent again.');
      } else previous.followers.push(hold);
      return;
    }
    /** End the approval if its decision deadline passes. */
    function expired() {
      const active = groups.get(hold.approvalId);
      if (active && !active.ended) end(active, refusalMessage('timeout'));
      groups.delete(hold.approvalId);
    }
    const timer = setTimeout(expired, limit);
    timer.unref();
    const group: Group = {
      expiresAt: Date.now() + limit,
      first: hold,
      followers: [],
      timer,
      sending: false,
      attempted: false,
      retained: false,
      retried: false,
      finishing: false,
      ended: false,
    };
    groups.set(hold.approvalId, group);
    if (!driver.waiting(hold.thread, hold.approvalId)) end(group, STOPPED);
  }

  /** Stop taking approvals and close pending waits. */
  function stop() {
    stopped = true;
    for (const [approvalId, group] of groups) {
      // Keep an action already being sent on its original answer path.
      if (group.sending) continue;
      if (!group.ended) end(group, STOPPED);
      groups.delete(approvalId);
    }
  }

  /** Count individual calls still waiting for a decision. */
  function heldCount() {
    let count = 0;
    for (const group of groups.values()) {
      if (!group.ended) count++;
    }
    return count;
  }

  /** End pending approvals for a thread that has stopped. */
  function endThread(thread: string) {
    for (const [approvalId, group] of groups) {
      if (group.first.thread !== thread) continue;
      if (stopped && group.sending) continue;
      end(group, STOPPED);
      groups.delete(approvalId);
    }
  }

  /** Restore waiting notifications after checking Server support. */
  function resume(value: boolean) {
    if (stopped) return;
    supported = value;
    for (const group of groups.values()) {
      if (group.ended) continue;
      if (!supported) end(group, 'This server cannot wait for approval. Nothing was sent.');
      else if (!group.finishing || (group.retained && !group.retried)) {
        driver.waiting(group.first.thread, group.first.approvalId);
      }
    }
  }

  /** Return the latest time this thread must keep its approvals alive. */
  function until(thread: string) {
    let deadline = 0;
    for (const group of groups.values()) {
      if (group.first.thread === thread && !group.ended) {
        deadline = Math.max(deadline, group.expiresAt + 10_000);
      }
    }
    return deadline;
  }

  /** Check that a pending retry still belongs to this approval and thread. */
  function isRetained(approvalId: string, thread: string) {
    const group = groups.get(approvalId);
    return !!group && group.first.thread === thread && group.finishing &&
      group.retained && !group.retried && !group.ended && Date.now() < group.expiresAt;
  }

  /** Return the deadline only for a currently retained request. */
  function retainedExpiresAt(approvalId: string, thread: string) {
    const group = groups.get(approvalId);
    return isRetained(approvalId, thread) ? group?.expiresAt : undefined;
  }

  return { add, settle, endThread, resume, until, stop, isRetained, retainedExpiresAt,
    /** Report how many tool calls are held. */
    get size() { return heldCount(); } };
}

/** Describe a refusal without claiming that an uncertain action never ran. */
function refusalMessage(state: string) {
  switch (state) {
    case 'denied':
      return 'The requester denied this action. Nothing was sent.';
    case 'expired':
      return 'The approval expired. Nothing was sent.';
    case 'cancelled':
      return 'The approval was cancelled. Nothing was sent.';
    case 'outcome_unknown':
      return 'The approval was already used; the tool may have received this action.';
    case 'timeout':
      return 'No decision arrived in time. Nothing was sent.';
    default:
      return 'This action was not approved. Nothing was sent.';
  }
}
