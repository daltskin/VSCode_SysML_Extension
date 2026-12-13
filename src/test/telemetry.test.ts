import * as assert from 'assert';
import { setImmediate } from 'node:timers';
import type { TelemetryLogger, TelemetrySender } from 'vscode';
import { operations, TelemetryService } from '../telemetry/telemetryService';
import { UsageIdentityStore } from '../telemetry/usageIdentity';

const connectionString = 'InstrumentationKey=00000000-0000-0000-0000-000000000000;'
  + 'IngestionEndpoint=https://westeurope-5.in.applicationinsights.azure.com/';

function harness(
  level: 'all' | 'error' | 'crash' | 'off' = 'all', enabled = true,
  now: () => number = Date.now,
) {
  const requests: NonNullable<Parameters<typeof globalThis.fetch>[1]>[] = [];
  let storedId: string | undefined;
  let randomCalls = 0;
  const identity = new UsageIdentityStore({
    read: () => storedId,
    write: async value => { storedId = value; },
  }, () => `00000000-0000-4000-8000-${String(++randomCalls).padStart(12, '0')}`);
  let sender: TelemetrySender;
  let changed = () => {};
  const permissions = { enabled, level };
  const logger = {
    get isUsageEnabled() { return permissions.level === 'all'; },
    get isErrorsEnabled() { return ['all', 'error'].includes(permissions.level); },
    onDidChangeEnableStates: (listener: () => void) => {
      changed = listener;
      return { dispose() {} };
    },
    logUsage: (name: string, data: Record<string, unknown>) =>
      sender.sendEventData(`anwestm.sysml-v2-support/${name}`, data),
    logError: (name: string, data: Record<string, unknown>) =>
      sender.sendEventData(`anwestm.sysml-v2-support/${name}`, data),
    dispose() {},
  } as unknown as TelemetryLogger;
  const service = new TelemetryService({
    extensionId: 'anwestm.sysml-v2-support',
    identity,
    connectionString, enabled: () => permissions.enabled, now,
    metadata: { extensionVersion: '0.49.0', lspVersion: '0.30.0', vscodeVersion: '1.125.0',
      platform: 'linux', host: 'desktop' },
    createLogger: (supplied, options) => {
      sender = supplied;
      assert.deepStrictEqual(options,
        { ignoreBuiltInCommonProperties: true, ignoreUnhandledErrors: true });
      return logger;
    },
    fetch: async (_url, options) => {
      assert.ok(options);
      requests.push(options);
      return new globalThis.Response('', { status: 200 });
    },
  });
  return { service, requests, permissions, identity, storedId: () => storedId,
    changed: () => changed(), sender: () => sender };
}

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

suite('Telemetry privacy and consent', () => {
  test('new feature actions are allowlisted, documented and consent-controlled', async () => {
    const catalog = require('../../telemetry.json') as Record<string, unknown>;
    for (const component of ['architecture', 'markdown'] as const) {
      assert.ok(catalog[`sysml.${component}.operation`]);
      for (const action of operations[component]) {
        for (const outcome of ['success', 'cancelled', 'rejected', 'failure'] as const) {
          for (const level of ['all', 'error', 'off'] as const) {
            const state = harness(level);
            state.service.operation(component, action, outcome, 12.6);
            await tick();
            assert.equal(state.requests.length, level === 'all' ? 1 : 0);
            if (state.requests.length) {
              const event = JSON.parse(state.requests[0].body as string).data.baseData;
              assert.equal(event.name, `sysml.${component}.operation`);
              assert.equal(event.properties.action, action);
              assert.equal(event.properties.outcome, outcome);
              assert.equal(event.measurements.durationMs, 13);
            }
            state.service.dispose();
          }
        }
      }
    }
    const state = harness();
    state.service.panelOpened('architecture');
    await tick();
    assert.equal(JSON.parse(state.requests[0].body as string).data.baseData.properties.panel,
      'architecture');
    state.service.dispose();
  });

  test('new feature events reject model content and non-allowlisted actions', async () => {
    const state = harness();
    for (const component of ['architecture', 'markdown']) {
      for (const extra of ['path', 'selectedId', 'targetId', 'question', 'model', 'message']) {
        state.sender().sendEventData(`anwestm.sysml-v2-support/sysml.${component}.operation`, {
          action: component === 'architecture' ? 'trace' : 'preview', outcome: 'success',
          [extra]: '/private/model.sysml SecretRequirement',
        });
      }
      state.sender().sendEventData(`anwestm.sysml-v2-support/sysml.${component}.operation`, {
        action: 'SecretRequirement', outcome: 'success',
      });
    }
    await tick();
    assert.equal(state.requests.length, 0);
    state.permissions.enabled = false;
    state.service.panelOpened('architecture');
    state.service.operation('markdown', 'preview', 'success');
    state.service.operation('architecture', 'trace', 'success');
    await tick();
    assert.equal(state.requests.length, 0);
    state.service.dispose();
  });

  for (const level of ['all', 'error', 'crash', 'off'] as const) {
    for (const enabled of [true, false]) {
      test(`${level}, extension enabled=${enabled}`, async () => {
        const state = harness(level, enabled);
        state.service.activated(10);
        state.service.error('language', 'start', 'start-failed');
        await tick();
        assert.strictEqual(state.requests.length,
          enabled ? level === 'all' ? 2 : level === 'error' ? 1 : 0 : 0);
        await state.identity.settled();
        assert.strictEqual(!!state.storedId(), enabled && level === 'all');
        if (level === 'error' && state.requests.length) {
          assert.deepStrictEqual(JSON.parse(state.requests[0].body as string).tags,
            { 'ai.location.ip': '0.0.0.0' });
        }
        state.service.dispose();
      });
    }
  }

  test('rejects sensitive content, arbitrary names, raw errors and unknown properties', async () => {
    const state = harness();
    const sensitive = '/home/private/model.sysml user@example.com SecretRequirement';
    state.service.operation('visualizer', 'change-view', 'success', 5, sensitive);
    state.sender().sendEventData(sensitive, { action: 'change-view', outcome: 'success' });
    state.sender().sendEventData('anwestm.sysml-v2-support/sysml.visualizer.operation', {
      action: 'change-view', outcome: 'success', model: sensitive,
    });
    state.sender().sendErrorData(new Error(sensitive));
    state.service.activated(Number.NaN);
    await tick();
    assert.strictEqual(state.requests.length, 0);
    state.service.dispose();
  });

  test('sends only the documented envelope and omits automatic identifiers', async () => {
    const state = harness();
    state.service.operation('visualizer', 'change-view', 'success', 12.6, 'elk');
    await tick();
    const request = state.requests[0];
    const envelope = JSON.parse(request.body as string);
    assert.deepStrictEqual(envelope.tags, { 'ai.location.ip': '0.0.0.0',
      'ai.user.id': '00000000-0000-4000-8000-000000000001',
      'ai.session.id': '00000000-0000-4000-8000-000000000002' });
    assert.deepStrictEqual(envelope.data.baseData, {
      ver: 2, name: 'sysml.visualizer.operation',
      properties: { action: 'change-view', outcome: 'success', view: 'elk', schemaVersion: '2',
        extensionVersion: '0.49.0', lspVersion: '0.30.0', vscodeVersion: '1.125.0',
        host: 'desktop', platform: 'linux' }, measurements: { durationMs: 13, sequence: 1 },
    });
    assert.strictEqual(request.credentials, 'omit');
    assert.strictEqual(request.redirect, 'error');
    state.service.dispose();
  });

  test('adds bounded server timings only to sampled model operations', async () => {
    const state = harness();
    state.service.modelOperation('success', 40.4, {
      parseTimeMs: 12.4, modelBuildTimeMs: 27.6,
    });
    await tick();
    const baseData = JSON.parse(state.requests[0].body as string).data.baseData;
    assert.deepStrictEqual(baseData.properties, {
      action: 'model', outcome: 'success', schemaVersion: '2',
      extensionVersion: '0.49.0', lspVersion: '0.30.0', vscodeVersion: '1.125.0',
      host: 'desktop', platform: 'linux',
    });
    assert.deepStrictEqual(baseData.measurements, {
      durationMs: 40, parseTimeMs: 12, modelBuildTimeMs: 28, sequence: 1,
    });
    state.sender().sendEventData('anwestm.sysml-v2-support/sysml.visualizer.operation', {
      action: 'change-view', outcome: 'success', parseTimeMs: 12,
    });
    await tick();
    assert.strictEqual(state.requests.length, 1);
    state.service.dispose();
  });

  test('rechecks permission immediately before dispatch and does not replay after re-enable', async () => {
    const state = harness();
    state.service.activated(10);
    state.permissions.enabled = false;
    state.service.permissionsChanged();
    await state.identity.settled();
    assert.strictEqual(state.storedId(), undefined);
    await tick();
    assert.strictEqual(state.requests.length, 0);
    state.permissions.enabled = true;
    await tick();
    assert.strictEqual(state.requests.length, 0);
    state.service.dispose();
  });

  test('aborts sent requests when global permission changes', async () => {
    const state = harness();
    state.service.activated(10);
    await Promise.resolve();
    await Promise.resolve();
    state.permissions.level = 'off';
    state.changed();
    assert.strictEqual(state.requests[0].signal?.aborted, true);
    state.service.dispose();
  });

  test('disposal never flushes pending events', async () => {
    const state = harness();
    state.service.activated(10);
    state.service.dispose();
    await tick();
    assert.strictEqual(state.requests.length, 0);
  });

  test('bounds outstanding requests and drops excess events', async () => {
    const state = harness();
    for (let index = 0; index < 100; index++) state.service.activated(10);
    await tick();
    assert.strictEqual(state.requests.length, 2);
    state.service.dispose();
  });

  test('samples model operations once per minute without throttling reviewed errors', async () => {
    let now = 100_000;
    const state = harness('all', true, () => now);
    state.service.operation('language', 'model', 'success', 10);
    await tick();
    state.service.operation('language', 'model', 'cancelled', 20);
    await tick();
    state.service.error('language', 'model', 'request-failed');
    await tick();
    now += 59_999;
    state.service.operation('language', 'model', 'failure', 30);
    await tick();
    assert.strictEqual(state.requests.length, 2);
    now += 1;
    state.service.operation('language', 'model', 'cancelled', 40);
    await tick();
    assert.strictEqual(state.requests.length, 3);
    assert.deepStrictEqual(state.requests.map(request => {
      const envelope = JSON.parse(request.body as string);
      return [envelope.data.baseData.name, envelope.data.baseData.properties.outcome];
    }), [
      ['sysml.language.operation', 'success'],
      ['sysml.error', undefined],
      ['sysml.language.operation', 'cancelled'],
    ]);
    state.service.dispose();
  });
});
