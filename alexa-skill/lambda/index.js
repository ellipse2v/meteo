// Alexa skill « Ma météo »: the forecast of the site ellipse2v/meteo, computed here with the same
// modules (./site), read aloud and shown on Echo Show.
// "Alexa, ouvre ma météo" (today), "Alexa, demande à ma météo pour demain".
const Alexa = require('ask-sdk-core');
const config = require('./config');
const document = require('./apl/meteo.json');
require('./fetch-shim').install();

const ssml = (text) => String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Data source of the APL document: the card of the day, or tomorrow first in the day list.
function datasource(data, which) {
    const days = data.days || [];
    const d1 = days[1];
    const now = which === 'tomorrow' && d1
        ? { emoji: d1.emoji, t: d1.tmax, label: d1.cond, range: `${d1.tmin} / ${d1.tmax}`, wind: d1.rain }
        : data.now;
    return {
        meteo: {
            city: data.city,
            updated: data.updated ? `Mis à jour à ${data.updated}` : '',
            now,
            hours: which === 'tomorrow' ? [] : data.hours,
            days: which === 'tomorrow' ? days.slice(1) : days,
            title: which === 'tomorrow' ? 'Demain' : 'Maintenant',
        },
    };
}

function supportsApl(requestEnvelope) {
    const dev = requestEnvelope && requestEnvelope.context && requestEnvelope.context.System && requestEnvelope.context.System.device;
    return !!(dev && dev.supportedInterfaces && dev.supportedInterfaces['Alexa.Presentation.APL']);
}

async function answer(handlerInput, which, load = (opts) => import('./meteo.mjs').then((m) => m.weatherFor(opts))) {
    const rb = handlerInput.responseBuilder;
    let data;
    try {
        data = await load({ siteUrl: config.siteUrl, city: config.city });
    } catch (e) {
        console.log('Weather: ' + (e && e.stack));
        return rb.speak('Je n’arrive pas à obtenir la météo. ' + ssml(e.message)).getResponse();
    }
    rb.speak(ssml(data.speech[which]));
    if (supportsApl(handlerInput.requestEnvelope)) {
        rb.addDirective({
            type: 'Alexa.Presentation.APL.RenderDocument',
            token: 'meteo',
            document,
            datasources: datasource(data, which),
        });
    }
    return rb.withShouldEndSession(true).getResponse();
}

const intent = (name) => (h) => Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' && Alexa.getIntentName(h.requestEnvelope) === name;

const LaunchHandler = {
    canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'LaunchRequest',
    handle: (h) => answer(h, 'today'),
};
const TodayHandler = { canHandle: intent('TodayIntent'), handle: (h) => answer(h, 'today') };
const TomorrowHandler = { canHandle: intent('TomorrowIntent'), handle: (h) => answer(h, 'tomorrow') };

const HelpHandler = {
    canHandle: (h) => intent('AMAZON.HelpIntent')(h) || intent('AMAZON.FallbackIntent')(h),
    handle: (h) => h.responseBuilder.speak('Dites : aujourd’hui, ou demain.').reprompt('Aujourd’hui ou demain ?').getResponse(),
};

const StopHandler = {
    canHandle: (h) => ['AMAZON.CancelIntent', 'AMAZON.StopIntent', 'AMAZON.NavigateHomeIntent'].some((n) => intent(n)(h)),
    handle: (h) => h.responseBuilder.withShouldEndSession(true).getResponse(),
};

const SessionEndedHandler = {
    canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'SessionEndedRequest',
    handle: (h) => h.responseBuilder.getResponse(),
};

const ErrorHandler = {
    canHandle: () => true,
    handle: (h, error) => {
        console.log('Error: ' + (error && error.stack));
        return h.responseBuilder.speak('Désolé, la météo n’est pas disponible.').getResponse();
    },
};

const skill = Alexa.SkillBuilders.custom()
    .addRequestHandlers(LaunchHandler, TodayHandler, TomorrowHandler, HelpHandler, StopHandler, SessionEndedHandler)
    .addErrorHandlers(ErrorHandler)
    .create();

// Async handler: the Node.js 24 Lambda runtime no longer accepts callback handlers (SkillBuilder.lambda()).
exports.handler = async (event, context) => skill.invoke(event, context);

exports._test = { datasource, supportsApl, answer, ssml };
