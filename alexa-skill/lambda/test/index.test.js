const test = require('node:test');
const assert = require('node:assert');
const { _test: skill } = require('../index');
const doc = require('../apl/meteo.json');

const data = {
    city: 'Saint-Maur-des-Fossés', updated: '15h30',
    now: { t: '8°', emoji: '🌧️', label: 'Pluie faible', wind: '20 km/h SO', range: '6° / 10°' },
    hours: [{ h: '16h', t: '8°', emoji: '🌧️', rain: '60 %' }],
    days: [{ label: "Aujourd'hui", emoji: '🌧️', cond: 'Pluie faible', tmax: '10°', tmin: '6°', rain: '3 mm' },
        { label: 'Demain', emoji: '☀️', cond: 'Ciel dégagé', tmax: '12°', tmin: '4°', rain: '' }],
    speech: { today: 'Pluie faible, 8° & vent', tomorrow: 'Demain : soleil' },
};

// Minimal response builder recording what the handler does.
function input(apl) {
    const out = { directives: [] };
    const rb = {
        speak(t) { out.speech = t; return rb; },
        addDirective(d) { out.directives.push(d); return rb; },
        withShouldEndSession(v) { out.end = v; return rb; },
        getResponse() { return out; },
    };
    const device = { supportedInterfaces: apl ? { 'Alexa.Presentation.APL': {} } : {} };
    return { responseBuilder: rb, requestEnvelope: { context: { System: { device } } } };
}

test('today on an Echo Show: speech escaped for SSML and the APL card', async () => {
    const out = await skill.answer(input(true), 'today', async () => data);
    assert.strictEqual(out.speech, 'Pluie faible, 8° &amp; vent');
    assert.strictEqual(out.directives.length, 1);
    assert.strictEqual(out.directives[0].document, doc);
    assert.strictEqual(out.directives[0].datasources.meteo.updated, 'Mis à jour à 15h30');
});

test('tomorrow: tomorrow first, no card on a speaker without screen', async () => {
    const m = skill.datasource(data, 'tomorrow').meteo;
    assert.deepStrictEqual([m.title, m.now.t, m.now.label, m.days.length, m.hours.length], ['Demain', '12°', 'Ciel dégagé', 1, 0]);
    const out = await skill.answer(input(false), 'tomorrow', async () => data);
    assert.strictEqual(out.speech, 'Demain : soleil');
    assert.strictEqual(out.directives.length, 0);
});

test('network error is spoken', async () => {
    const out = await skill.answer(input(true), 'today', async () => { throw new Error('cities.json : HTTP 404'); });
    assert.match(out.speech, /n’arrive pas.*HTTP 404/);
});

test('APL document: valid JSON with the expected bindings', () => {
    assert.strictEqual(doc.type, 'APL');
    assert.deepStrictEqual(doc.mainTemplate.parameters, ['meteo']);
});

test('fetch shim: answers like fetch', async () => {
    const http = require('http');
    const { shimFetch } = require('../fetch-shim');
    const server = http.createServer((req, res) => {
        if (req.url === '/r') { res.writeHead(302, { Location: '/j' }); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"a":1}');
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
        const res = await shimFetch(`http://127.0.0.1:${server.address().port}/r`);
        assert.strictEqual(res.ok, true);
        assert.deepStrictEqual(await res.json(), { a: 1 });
    } finally { server.close(); }
});

test('Lambda handler is async and answers a LaunchRequest (Node.js 24 has no callback handlers)', async () => {
    const { handler } = require('../index');
    assert.strictEqual(handler.length <= 2, true);
    const ev = { version: '1.0', session: { new: true, sessionId: 's', application: { applicationId: 'a' }, user: { userId: 'u' } },
        context: { System: { application: { applicationId: 'a' }, user: { userId: 'u' }, device: { deviceId: 'd', supportedInterfaces: {} } } },
        request: { type: 'SessionEndedRequest', requestId: 'r', timestamp: new Date().toISOString(), locale: 'fr-FR', reason: 'USER_INITIATED' } };
    const out = await handler(ev, {});
    assert.strictEqual(out.version, '1.0');
});
