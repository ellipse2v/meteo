// Alexa skill « Ma météo »: the forecast of the site ellipse2v/meteo, computed here with the same
// modules (./site), read aloud and shown on Echo Show.
// "Alexa, ouvre ma météo" (rest of today, tomorrow from 18h), "… pour demain", "… pour la semaine".
const Alexa = require('ask-sdk-core');
const config = require('./config');
const document = require('./apl/meteo.json');
require('./fetch-shim').install();

const ssml = (text) => String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Data source of the APL document for a view: 'auto', 'today', 'tomorrow' or 'week'.
function datasource(data, view) {
    const v = data.views[view];
    const day = v.day;
    // the big block: now for today and the week, the day itself for tomorrow
    const head = view === 'tomorrow' || (view === 'auto' && v.title === 'Demain')
        ? { emoji: day ? day.emoji : '', t: day ? day.tmax : '', label: day ? day.label : '', range: day ? day.range : '' }
        : { emoji: data.now.emoji, t: data.now.t, label: data.now.label, range: day ? day.range : '' };
    return {
        meteo: {
            city: data.city,
            updated: data.updated ? `Mis à jour à ${data.updated}` : '',
            title: v.title,
            now: head,
            periods: v.periods || [],
            days: v.days || [],
        },
    };
}

function supportsApl(requestEnvelope) {
    const dev = requestEnvelope && requestEnvelope.context && requestEnvelope.context.System && requestEnvelope.context.System.device;
    return !!(dev && dev.supportedInterfaces && dev.supportedInterfaces['Alexa.Presentation.APL']);
}

async function answer(handlerInput, view, load = (opts) => import('./meteo.mjs').then((m) => m.weatherFor(opts))) {
    const rb = handlerInput.responseBuilder;
    let data;
    try {
        data = await load({ siteUrl: config.siteUrl, city: config.city });
    } catch (e) {
        console.log('Weather: ' + (e && e.stack));
        return rb.speak('Je n’arrive pas à obtenir la météo. ' + ssml(e.message)).getResponse();
    }
    rb.speak(ssml(data.views[view].speech));
    if (supportsApl(handlerInput.requestEnvelope)) {
        rb.addDirective({
            type: 'Alexa.Presentation.APL.RenderDocument',
            token: 'meteo',
            document,
            datasources: datasource(data, view),
        });
    }
    return rb.withShouldEndSession(true).getResponse();
}

const intent = (name) => (h) => Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest' && Alexa.getIntentName(h.requestEnvelope) === name;

const LaunchHandler = {
    canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'LaunchRequest',
    handle: (h) => answer(h, 'auto'),
};
const TodayHandler = { canHandle: intent('TodayIntent'), handle: (h) => answer(h, 'today') };
const TomorrowHandler = { canHandle: intent('TomorrowIntent'), handle: (h) => answer(h, 'tomorrow') };
const WeekHandler = { canHandle: intent('WeekIntent'), handle: (h) => answer(h, 'week') };

const HelpHandler = {
    canHandle: (h) => intent('AMAZON.HelpIntent')(h) || intent('AMAZON.FallbackIntent')(h),
    handle: (h) => h.responseBuilder.speak('Dites : aujourd’hui, demain, ou la semaine.').reprompt('Aujourd’hui, demain ou la semaine ?').getResponse(),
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
    .addRequestHandlers(LaunchHandler, TodayHandler, TomorrowHandler, WeekHandler, HelpHandler, StopHandler, SessionEndedHandler)
    .addErrorHandlers(ErrorHandler)
    .create();

// Async handler: the Lambda runtimes from Node.js 24 on no longer accepts callback handlers (SkillBuilder.lambda()).
exports.handler = async (event, context) => skill.invoke(event, context);

exports._test = { datasource, supportsApl, answer, ssml };
