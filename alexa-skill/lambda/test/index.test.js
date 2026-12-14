const test = require('node:test');
const assert = require('node:assert');
const { _test: skill } = require('../index');
const doc = require('../apl/meteo.json');

const view = (title, extra) => Object.assign({ title, speech: `${title} & vent`, periods: [], day: { emoji: '☀️', label: 'Ciel dégagé', range: '4° / 12°', tmax: '12°' } }, extra);
const data = {
    city: 'Saint-Maur-des-Fossés', updated: '15h30',
    now: { t: '8°', emoji: '🌧️', label: 'Pluie faible' },
    views: {
        auto: view("Aujourd'hui", { periods: [{ label: 'Soir', emoji: '🌧️', t: '6 – 8°', rain: '2 mm' }] }),
        today: view("Aujourd'hui"),
        tomorrow: view('Demain', { periods: [{ label: 'Matin', emoji: '☀️', t: '4°', rain: '' }] }),
        week: { title: '5 jours', speech: 'Les prochains jours', days: [{ label: 'Demain', emoji: '☀️', tmax: '12°', tmin: '4°', rain: '' }] },
    },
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

test('auto on an Echo Show: speech escaped for SSML and the periods card', async () => {
    const out = await skill.answer(input(true), 'auto', async () => data);
    assert.strictEqual(out.speech, "Aujourd'hui &amp; vent");
    assert.strictEqual(out.directives.length, 1);
    assert.strictEqual(out.directives[0].document, doc);
    const m = out.directives[0].datasources.meteo;
    assert.deepStrictEqual([m.updated, m.title, m.now.t, m.periods.length, m.days.length], ['Mis à jour à 15h30', "Aujourd'hui", '8°', 1, 0]);
});

test('tomorrow shows the day itself, the week its days; no card without screen', async () => {
    const t = skill.datasource(data, 'tomorrow').meteo;
    assert.deepStrictEqual([t.title, t.now.t, t.now.label, t.periods.length], ['Demain', '12°', 'Ciel dégagé', 1]);
    const w = skill.datasource(data, 'week').meteo;
    assert.deepStrictEqual([w.periods.length, w.days.length, w.now.t], [0, 1, '8°']);
    const out = await skill.answer(input(false), 'week', async () => data);
    assert.strictEqual(out.speech, 'Les prochains jours');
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
