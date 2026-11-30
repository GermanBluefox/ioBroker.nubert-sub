'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fixMatchRules } = require('../../lib/dbusfix');

/** Minimal stand-in for a dbus-next MessageBus that records the daemon calls. */
function fakeBus() {
    const calls = [];
    return {
        calls,
        _matchRules: {},
        _connection: { stream: { writable: true } },
        call(msg) {
            calls.push(`${msg.member} ${msg.body[0]}`);
            return Promise.resolve();
        },
    };
}

const RULE = "type='signal',path='/org/bluez/hci0/dev_X',member='PropertiesChanged'";

test('a match rule is registered once and released when the last user is gone', async () => {
    const bus = fakeBus();
    fixMatchRules(bus);

    await bus._addMatch(RULE);
    await bus._addMatch(RULE);
    assert.deepEqual(bus.calls, [`AddMatch ${RULE}`]);

    await bus._removeMatch(RULE);
    assert.deepEqual(bus.calls, [`AddMatch ${RULE}`]);

    await bus._removeMatch(RULE);
    assert.deepEqual(bus.calls, [`AddMatch ${RULE}`, `RemoveMatch ${RULE}`]);
    assert.deepEqual(bus._matchRules, {});
});

test('many connect/disconnect cycles keep at most one rule at the daemon', async () => {
    const bus = fakeBus();
    fixMatchRules(bus);

    for (let i = 0; i < 600; i++) {
        await bus._addMatch(RULE);
        await bus._removeMatch(RULE);
    }
    const adds = bus.calls.filter(c => c.startsWith('AddMatch')).length;
    const removes = bus.calls.filter(c => c.startsWith('RemoveMatch')).length;
    assert.equal(adds - removes, 0);
});

test('removing an unknown rule does nothing', async () => {
    const bus = fakeBus();
    fixMatchRules(bus);
    await bus._removeMatch(RULE);
    assert.deepEqual(bus.calls, []);
});

test('nothing is sent once the connection is closed', async () => {
    const bus = fakeBus();
    fixMatchRules(bus);
    await bus._addMatch(RULE);
    bus._connection.stream.writable = false;
    await bus._removeMatch(RULE);
    assert.deepEqual(bus.calls, [`AddMatch ${RULE}`]);
});
