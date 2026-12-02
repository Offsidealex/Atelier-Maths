const $ = id => document.getElementById(id);
const code = $('code');
const output = $('output');
const plots = $('plots');
const plotList = $('plot-list');
const samples = {
  library: '# Calculer une moyenne avec NumPy\n\nimport numpy as np\nnotes = np.array([10, 12, 14, 16])\nprint("Moyenne :", np.mean(notes))\n',
  hello: '# Mon premier programme Python\n\nmessage = "Bonjour !"\nprint(message)\n',
  loop: '# Afficher la table de 7\n\nfor nombre in range(1, 11):\n    print(nombre, "× 7 =", nombre * 7)\n',
  input: '# Saisis ton prénom dans « Entrées pour input() ».\n\nprenom = input("Ton prénom ? ")\nprint("Bonjour", prenom + " !")\n'
};

let storageKey;
let worker;
let busy = false;
let outputSize = 0;
const outputLimit = 50000;
const tokens = /(?<comment>#[^\r\n]*)|(?<string>"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(?<keyword>\b(?:and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b)|(?<number>\b\d+(?:\.\d+)?\b)|(?<builtin>\b(?:print|input|range|len|float|int|str|list|sum|round|type|enumerate|zip|dict|set|bool|open|abs|pow|min|max)\b)/g;

function syncScroll() {
  $('highlight').scrollLeft = code.scrollLeft;
  $('highlight').scrollTop = code.scrollTop;
  $('numbers').scrollTop = code.scrollTop;
}
function position() {
  const before = code.value.slice(0, code.selectionStart).split('\n');
  $('position').textContent = 'Ligne ' + before.length + ', colonne ' + (before.at(-1).length + 1);
}
function refresh() {
  const fragment = document.createDocumentFragment();
  let end = 0;
  for (const match of code.value.matchAll(tokens)) {
    fragment.append(code.value.slice(end, match.index));
    const span = document.createElement('span');
    span.className = Object.keys(match.groups).find(key => match.groups[key] !== undefined);
    span.textContent = match[0];
    fragment.append(span);
    end = match.index + match[0].length;
  }
  fragment.append(code.value.slice(end) + '\n');
  $('highlight').replaceChildren(fragment);
  $('numbers').textContent = code.value.split('\n').map((_, i) => i + 1).join('\n') + '\n';
  syncScroll();
  position();
  try {
    if (storageKey) {
      const programme = linkedProgramme && {
        id: linkedProgramme.id,
        revision: linkedProgramme.revision
      };
      localStorage.setItem(storageKey, JSON.stringify({
        code: code.value, name: $('filename').textContent, programme
      }));
    }
  } catch {
    // The editor still works when browser storage is disabled.
  }
}
function setProgram(text, name) {
  detachProgramme();
  code.value = text;
  code.setSelectionRange(0, 0);
  $('filename').textContent = name;
  refresh();
}
function allowReplace() {
  return !code.value.trim() || confirm('Remplacer le programme affiché ? Télécharge-le d’abord si tu veux le conserver.');
}
function append(text, error = false) {
  if (outputSize >= outputLimit) return;
  const span = document.createElement('span');
  if (error) span.className = 'error';
  span.textContent = text.slice(0, outputLimit - outputSize);
  outputSize += span.textContent.length;
  output.append(span);
  if (outputSize >= outputLimit) output.append('\n… Sortie limitée à 50 000 caractères.\n');
  output.scrollTop = output.scrollHeight;
}
function appendPlot(png) {
  if (plotList.childElementCount >= 12 || typeof png !== 'string' ||
      png.length > 8000000 || !png.startsWith('iVBORw0KGgo')) return;
  const image = document.createElement('img');
  image.alt = 'Figure Matplotlib ' + (plotList.childElementCount + 1);
  image.src = 'data:image/png;base64,' + png;
  plotList.append(image);
  plots.hidden = false;
}
function clear() {
  plotList.replaceChildren();
  plots.hidden = true;
  output.replaceChildren();
  outputSize = 0;
}
function state(message, running) {
  busy = running;
  $('status').textContent = message;
  $('run').disabled = running;
  $('stop').disabled = !running;
}
function discardWorker() {
  worker?.terminate();
  worker = undefined;
}
function run() {
  if (busy || $('workbench').hidden) return;
  clear();
  try {
    const starting = !worker;
    if (starting) {
      worker = new Worker('python-worker.js?v=5');
      worker.onmessage = ({data}) => {
        if (data.type === 'plot') appendPlot(data.png);
        if (data.type === 'stdout') append(data.text);
        if (data.type === 'stderr') append(data.text, true);
        if (data.type === 'packages') state('Chargement des bibliothèques…', true);
        if (data.type === 'ready') state('Exécution en cours…', true);
        if (data.type === 'done') state(data.failed ? 'Erreur Python' : 'Exécution terminée', false);
        if (data.type === 'startup-error') {
          append('Python n’a pas pu démarrer. Vérifie la connexion puis réessaie.\n', true);
          discardWorker();
          state('Chargement impossible', false);
        }
      };
      worker.onerror = () => {
        append('Le moteur Python a rencontré un problème.\n', true);
        discardWorker();
        state('Moteur interrompu', false);
      };
    }
    state(starting ? 'Chargement de Python…' : 'Exécution en cours…', true);
    worker.postMessage({code: code.value, inputs: $('inputs').value});
  } catch {
    append('Impossible de lancer le moteur Python dans ce navigateur.\n', true);
    discardWorker();
    state('Chargement impossible', false);
  }
}
code.addEventListener('input', refresh);
code.addEventListener('scroll', syncScroll);
for (const event of ['keyup', 'click', 'select']) code.addEventListener(event, position);
code.addEventListener('keydown', event => {
  const start = code.selectionStart;
  const end = code.selectionEnd;
  const line = code.value.slice(0, start).split('\n').at(-1);
  if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
    event.preventDefault();
    code.setRangeText('    ', start, end, 'end');
    refresh();
  } else if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.isComposing) {
    event.preventDefault();
    const indent = line.match(/^[ \t]*/)[0];
    code.setRangeText('\n' + indent + (line.trimEnd().endsWith(':') ? '    ' : ''), start, end, 'end');
    refresh();
  }
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    run();
  }
});
$('run').onclick = run;
$('stop').onclick = () => {
  discardWorker();
  append('\nExécution interrompue.\n');
  state('Arrêté', false);
};
$('clear').onclick = clear;
$('new').onclick = () => {
  if (!allowReplace()) return;
  setProgram('', 'programme.py');
  code.focus();
};
$('open').onclick = () => $('file').click();
$('file').onchange = async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file || !allowReplace()) return;
  const version = editorVersion;
  try {
    const contents = await file.text();
    if (editorVersion !== version) return;
    setProgram(contents, file.name);
    code.focus();
  } catch {
    append('Impossible de lire ce fichier.\n', true);
  }
};
$('save').onclick = () => {
  const url = URL.createObjectURL(new Blob([code.value], {type: 'text/x-python;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = $('filename').textContent.replace(/(?:\.py)?$/i, '.py');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('example').onchange = event => {
  const choice = event.target.value;
  event.target.value = '';
  if (!choice || !allowReplace()) return;
  setProgram(samples[choice], 'programme.py');
  if (choice === 'input') $('stdin').open = true;
  code.focus();
};
function switchDraft(userId) {
  discardWorker();
  clear();
  state('Prêt', false);
  $('inputs').value = '';
  $('stdin').open = false;
  storageKey = userId ? 'atelier-python-draft-v1:' + userId : undefined;
  let saved;
  try {
    if (storageKey) saved = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    // Restore the starter program when browser storage is unavailable.
  }
  setProgram(userId ? saved?.code ?? samples.hello : '', saved?.name ?? 'programme.py');
  if (userId && typeof saved?.programme?.id === 'string' &&
      Number.isInteger(saved.programme.revision) && saved.programme.revision > 0) {
    linkProgramme({...saved.programme, name: saved.name ?? 'programme.py'});
  }
}
