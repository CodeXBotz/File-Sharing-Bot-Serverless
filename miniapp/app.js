const tg = window.Telegram.WebApp;
const $ = (id) => document.getElementById(id);
const fields = [...$('form').elements].filter((field) => field.name);

let saved = {};

const call = (name, input) =>
  new Promise((resolve, reject) =>
    tg.Serverless.call(name, input, (err, result) => {
      if (!err) return resolve(result);
      reject(new Error(err.type === 'ENDPOINT_ERROR' ? err.message : "Couldn't reach the bot. Check your connection and try again."));
    }),
  );

// A typo becomes NaN, which JSON sends as null and the bot refuses with a reason.
const read = (field) => {
  const text = field.value.trim();
  if (field.type === 'checkbox') return field.checked;
  if (field.dataset.type === 'number' || field.dataset.type === 'id') return text ? Number(text) : 0;
  if (field.dataset.type === 'ids') return text.split(/[\s,]+/).filter(Boolean).map(Number);
  return text;
};

function show(field, value) {
  if (field.type === 'checkbox') field.checked = value;
  else if (field.dataset.type === 'ids') field.value = value.join(' ');
  else field.value = field.dataset.type === 'id' && !value ? '' : value;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const changes = () => Object.fromEntries(fields.map((f) => [f.name, read(f)]).filter(([name, value]) => !same(value, saved[name])));

function showMessage(text = '') {
  $('message').textContent = text;
  $('message').hidden = !text;
}

function update() {
  const changed = Object.keys(changes()).length > 0;
  $('save').disabled = !changed;
  $('save').textContent = 'Save';
  tg[changed ? 'enableClosingConfirmation' : 'disableClosingConfirmation']();
}

$('form').oninput = () => {
  showMessage();
  update();
};
$('form').onsubmit = async (event) => {
  event.preventDefault();
  const sent = changes();
  $('save').disabled = true;
  $('save').textContent = 'Saving…';
  showMessage();
  try {
    await call('saveSettings', sent);
    Object.assign(saved, sent);
    update(); // still enabled if something was typed meanwhile
    if ($('save').disabled) $('save').textContent = 'Saved';
  } catch (e) {
    update();
    showMessage(e.message);
  }
};

tg.ready();
tg.expand();
try {
  saved = await call('getSettings', {});
  for (const field of fields) {
    show(field, saved[field.name]);
    saved[field.name] = read(field); // so that opening the page never counts as a change
  }
  $('status').hidden = true;
  $('form').hidden = false;
} catch (e) {
  $('status').textContent = e.message;
}
