import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  GeminiAntigravityProvider,
  type CommandRunner,
} from '@walkie-codie/providers';
import { InMemoryCliRunStore } from '../services/codie-store.js';

function createMockCliRunner(stdoutResultLine: string): {
  runner: CommandRunner;
  executed: Array<{ command: string; args: string[]; cwd?: string }>;
} {
  const executed: Array<{ command: string; args: string[]; cwd?: string }> = [];
  const runner: CommandRunner = {
    run(command, args, options) {
      executed.push({ command, args, cwd: options.cwd });
      let stdout = '';
      if (command === 'git' && args.includes('--porcelain')) {
        stdout = ' M README.md\n';
      } else if (command.endsWith('agy') || command.endsWith('claude')) {
        options.onStdoutLine?.(stdoutResultLine);
      }

      return {
        cancel: () => {},
        result: Promise.resolve({
          exitCode: 0,
          stdout,
          stderr: '',
        }),
      };
    },
  };

  return { runner, executed };
}

async function runPhase10Tests() {
  const tempRoot = path.join(os.tmpdir(), `codie-phase10-${Date.now()}`);
  await mkdir(tempRoot, { recursive: true });

  try {
    // 1. Persisted completed/awaiting_review run survives simulated backend restart
    const sharedStore = new InMemoryCliRunStore();
    const { runner: runner1 } = createMockCliRunner(
      JSON.stringify({
        event: 'result',
        conversation_id: 'conv_persist_001',
        result: {
          conversation_id: 'conv_persist_001',
          response: 'Updated docs and tests.',
        },
      })
    );

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/pulls') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ html_url: 'https://github.com/octocat/demo/pull/77' }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
    };

    const providerInstance1 = new GeminiAntigravityProvider({
      agyBin: '/usr/local/bin/agy',
      workspaceBaseDir: tempRoot,
      runner: runner1,
      fetchFn: mockFetch,
      cliRunStore: sharedStore,
    });

    const userId = randomUUID();
    const created = await providerInstance1.createTask({
      userId,
      repoFullName: 'octocat/demo',
      baseBranch: 'main',
      prompt: 'Document endpoints',
      userCredentials: { provider: 'gemini_antigravity', token: 'agy-pro' },
      repoAccessToken: 'gho_secret_should_never_persist',
    });

    await new Promise((resolve) => setTimeout(resolve, 40));

    // Verify stored record has metadata + status + prUrl, and NEVER persists repoAccessToken
    const savedRecord = await sharedStore.getRun(created.providerTaskId);
    assert.ok(savedRecord);
    assert.equal(savedRecord.userId, userId);
    assert.equal(savedRecord.status, 'awaiting_review');
    assert.equal(savedRecord.sessionId, 'conv_persist_001');
    assert.equal(savedRecord.prUrl, 'https://github.com/octocat/demo/pull/77');
    assert.equal(JSON.stringify(savedRecord).includes('gho_secret_should_never_persist'), false);

    // 2. Simulate backend restart: brand-new provider instance with empty in-memory map
    const { runner: runner2, executed: executedAfterRestart } = createMockCliRunner(
      JSON.stringify({
        event: 'result',
        conversation_id: 'conv_persist_001',
        result: {
          conversation_id: 'conv_persist_001',
          response: 'Follow-up applied after restart.',
        },
      })
    );
    const providerAfterRestart = new GeminiAntigravityProvider({
      agyBin: '/usr/local/bin/agy',
      workspaceBaseDir: tempRoot,
      runner: runner2,
      fetchFn: mockFetch,
      cliRunStore: sharedStore,
    });

    const statusAfterRestart = await providerAfterRestart.getTaskStatus(
      created.providerTaskId,
      { provider: 'gemini_antigravity', token: 'agy-pro' }
    );
    assert.equal(statusAfterRestart.status, 'awaiting_review');
    assert.equal(
      statusAfterRestart.prUrl,
      'https://github.com/octocat/demo/pull/77'
    );
    assert.ok((statusAfterRestart.activityLog?.length ?? 0) > 0);

    // Create the cloned repo dir on disk as real git clone would, then send follow-up post-restart
    await mkdir(savedRecord.repoDir, { recursive: true });
    await providerAfterRestart.sendFollowup(
      created.providerTaskId,
      'Add changelog note',
      { provider: 'gemini_antigravity', token: 'agy-pro' },
      'gho_fresh_followup_token'
    );
    await new Promise((resolve) => setTimeout(resolve, 40));

    const agyFollowupCall = executedAfterRestart.find((c) => c.command.endsWith('agy'));
    assert.ok(agyFollowupCall);
    assert.ok(agyFollowupCall.args.includes('--conversation'));
    assert.ok(agyFollowupCall.args.includes('conv_persist_001'));

    // 3. Reconciling interrupted queued/in_progress runs on startup marks them failed cleanly
    await sharedStore.saveRun({
      id: 'agy_interrupted_001',
      userId,
      provider: 'gemini_antigravity',
      repoFullName: 'octocat/demo',
      baseBranch: 'main',
      branchName: 'walkiecodie/agy_interrupted_001',
      repoDir: path.join(tempRoot, 'agy_interrupted_001', 'repo'),
      status: 'in_progress',
      activityLog: [],
    });

    const reconciledCount = await providerAfterRestart.reconcileInterruptedRuns();
    assert.equal(reconciledCount, 1);

    const reconciledStatus = await providerAfterRestart.getTaskStatus(
      'agy_interrupted_001',
      { provider: 'gemini_antigravity', token: 'agy-pro' }
    );
    assert.equal(reconciledStatus.status, 'failed');
    assert.ok(
      reconciledStatus.activityLog?.some((e) =>
        e.message.toLowerCase().includes('interrupted')
      )
    );

    console.log('All Phase 10 CLI persistence & restart recovery tests passed!');
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
}

runPhase10Tests().catch((err) => {
  console.error('Phase 10 tests failed:', err);
  process.exit(1);
});
