'use strict';

/**
 * Work-around for a bug in dbus-next 0.10.2 (used by node-ble): MessageBus._addMatch and
 * _removeMatch call `Object.prototype.hasOwnProperty.call(match, this._matchRules)` with the
 * arguments swapped. The refcount check is therefore always false: every signal subscription
 * sends a new AddMatch to the D-Bus daemon and RemoveMatch is never sent. Each BLE connection
 * leaves a few match rules behind until the daemon refuses more
 * ("not allowed to add more match rules ... max_match_rules_per_connection=512").
 *
 * This replaces both methods on the given bus instance with a correct refcount.
 */

const { Message } = require('dbus-next');

/**
 * @param {string} member AddMatch or RemoveMatch
 * @param {string} match match rule
 */
function daemonCall(member, match) {
    return new Message({
        path: '/org/freedesktop/DBus',
        destination: 'org.freedesktop.DBus',
        interface: 'org.freedesktop.DBus',
        member,
        signature: 's',
        body: [match],
    });
}

/**
 * @typedef {object} MatchBus the parts of a dbus-next MessageBus used here
 * @property {Record<string, number>} _matchRules refcount per rule
 * @property {{ stream: { writable: boolean } }} [_connection] connection
 * @property {(msg: object) => Promise<unknown>} call send a message
 * @property {(match: string) => Promise<unknown>} [_addMatch] subscribe
 * @property {(match: string) => Promise<unknown>} [_removeMatch] unsubscribe
 * @property {boolean} [__nubertMatchFix] already patched
 */

/**
 * @param {MatchBus} bus dbus-next MessageBus instance
 */
function fixMatchRules(bus) {
    if (!bus || bus.__nubertMatchFix) {
        return;
    }
    bus.__nubertMatchFix = true;
    bus._matchRules = bus._matchRules || {};

    bus._addMatch = function (/** @type {string} */ match) {
        if (Object.prototype.hasOwnProperty.call(this._matchRules, match)) {
            this._matchRules[match] += 1;
            return Promise.resolve();
        }
        this._matchRules[match] = 1;
        return this.call(daemonCall('AddMatch', match));
    };

    bus._removeMatch = function (/** @type {string} */ match) {
        if (!Object.prototype.hasOwnProperty.call(this._matchRules, match)) {
            return Promise.resolve();
        }
        this._matchRules[match] -= 1;
        if (this._matchRules[match] > 0) {
            return Promise.resolve();
        }
        delete this._matchRules[match];
        if (!this._connection || !this._connection.stream || !this._connection.stream.writable) {
            return Promise.resolve();
        }
        return this.call(daemonCall('RemoveMatch', match));
    };
}

module.exports = { fixMatchRules };
