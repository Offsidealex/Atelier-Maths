const programmePanel = $('programmes');
const saveProgramme = $('save-programme');
const myProgrammes = $('my-programmes');
const copyProgramme = $('copy-programme');
const saveStatus = $('save-status');
const programmeStatus = $('programme-status');
const programmeList = $('programme-list');
const programmeMetadata = 'id,name,revision,updated_at';
let linkedProgramme;
let editorVersion = 0;
let programmeSession = 0;
let programmeBusy = false;

function programmeTable() {
  return authClient.from('atelier_python_programmes');
}

function programmeControls() {
  saveProgramme.disabled = programmeBusy;
  myProgrammes.disabled = programmeBusy;
  copyProgramme.disabled = programmeBusy;
  programmeList.querySelectorAll('button').forEach(button => { button.disabled = programmeBusy; });
}

function detachProgramme() {
  editorVersion++;
  linkedProgramme = undefined;
  saveStatus.textContent = '';
  programmeControls();
}

function resetProgrammes() {
  programmeSession++;
  programmeBusy = false;
  programmePanel.close();
  programmeList.replaceChildren();
  programmeStatus.textContent = '';
  saveStatus.textContent = '';
}

function linkProgramme(row) {
  linkedProgramme = row;
  $('filename').textContent = row.name;
  refresh();
}

async function listProgrammes(session) {
  const {data, error} = await programmeTable().select(programmeMetadata)
    .order('updated_at', {ascending: false}).order('id').limit(1000);
  if (session !== programmeSession) return;
  if (error) throw error;
  programmeList.replaceChildren();
  if (!data.length) {
    const item = document.createElement('li');
    item.textContent = 'Aucun programme enregistré.';
    programmeList.append(item);
  }
  for (const row of data) {
    const item = document.createElement('li');
    const open = document.createElement('button');
    open.type = 'button';
    open.textContent = row.name;
    open.onclick = () => openProgramme(row);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Supprimer';
    remove.setAttribute('aria-label', 'Supprimer ' + row.name);
    remove.onclick = () => deleteProgramme(row);
    const rename = document.createElement('button');
    rename.type = 'button';
    rename.textContent = 'Renommer';
    rename.setAttribute('aria-label', 'Renommer ' + row.name);
    rename.onclick = () => renameProgramme(row);
    item.append(open, rename, remove);
    programmeList.append(item);
  }
}

function setProgrammeStatus(message) {
  programmeStatus.textContent = programmePanel.open ? message : '';
  saveStatus.textContent = programmePanel.open ? '' : message;
}

async function programmeTask(operation) {
  if (programmeBusy || !activeUserId) return;
  const session = programmeSession;
  programmeBusy = true;
  programmeControls();
  setProgrammeStatus('Chargement…');
  try {
    await operation(session);
  } catch (error) {
    if (session === programmeSession) {
      setProgrammeStatus(error.code === '23505'
        ? 'Ce nom est déjà utilisé. Choisis un autre nom ou ouvre le programme pour le mettre à jour.'
        : 'Impossible de terminer l’opération. Vérifie ta connexion puis réessaie.');
    }
  } finally {
    if (session === programmeSession) {
      programmeBusy = false;
      programmeControls();
    }
  }
}

myProgrammes.onclick = () => {
  programmePanel.showModal();
  programmeTask(async session => {
    await listProgrammes(session);
    if (session === programmeSession) setProgrammeStatus('');
  });
};

function askProgrammeName(question, suggestedName) {
  const raw = prompt(question, suggestedName)?.trim();
  if (!raw) return;
  const name = /\.py$/i.test(raw) ? raw : raw + '.py';
  if (name.length > 100) {
    setProgrammeStatus('Le nom doit tenir sur 100 caractères, extension comprise.');
    return;
  }
  return name;
}

saveProgramme.onclick = () => {
  if (linkedProgramme) updateSavedProgramme(linkedProgramme);
  else createSavedProgramme();
};
copyProgramme.onclick = createSavedProgramme;

function createSavedProgramme() {
  if (code.value.length > 250000) {
    setProgrammeStatus('Le code dépasse 250 000 caractères.');
    return;
  }
  const name = askProgrammeName('Nom du programme', linkedProgramme ? '' : $('filename').textContent);
  if (!name) return;
  const version = editorVersion;
  const source = code.value;
  programmeTask(async session => {
    const {data, error} = await programmeTable().insert({name, code: source})
      .select(programmeMetadata).single();
    if (session !== programmeSession) return;
    if (error) throw error;
    if (version === editorVersion) linkProgramme(data);
    await refreshAfterChange(session, 'Programme enregistré.');
  });
}

function updateSavedProgramme(row) {
  if (code.value.length > 250000) {
    setProgrammeStatus('Le code dépasse 250 000 caractères.');
    return;
  }
  const source = code.value;
  programmeTask(async session => {
    const {data, error} = await programmeTable()
      .update({code: source, revision: row.revision + 1, updated_at: new Date().toISOString()})
      .eq('id', row.id).eq('revision', row.revision).select(programmeMetadata).maybeSingle();
    if (session !== programmeSession) return;
    if (error) throw error;
    if (data && linkedProgramme === row) linkProgramme(data);
    await refreshAfterChange(session, data
      ? 'Programme mis à jour.'
      : 'Le programme a changé depuis son ouverture. Enregistre une copie ou rouvre la version enregistrée.');
  });
}

function renameProgramme(row) {
  const name = askProgrammeName('Nouveau nom du programme', row.name);
  if (!name || name === row.name) return;
  programmeTask(async session => {
    const {data, error} = await programmeTable()
      .update({name, revision: row.revision + 1, updated_at: new Date().toISOString()})
      .eq('id', row.id).eq('revision', row.revision).select(programmeMetadata).maybeSingle();
    if (session !== programmeSession) return;
    if (error) throw error;
    if (data && linkedProgramme?.id === row.id && linkedProgramme.revision === row.revision) {
      linkProgramme(data);
    }
    await refreshAfterChange(session, data
      ? 'Programme renommé.'
      : 'Le programme avait déjà changé ou été supprimé.');
  });
}

async function refreshAfterChange(session, message) {
  try {
    if (programmePanel.open) await listProgrammes(session);
  } catch {
    message += ' La liste n’a pas pu être actualisée.';
  }
  if (session === programmeSession) setProgrammeStatus(message);
}

function openProgramme(row) {
  if (!allowReplace()) return;
  const version = editorVersion;
  const source = code.value;
  programmeTask(async session => {
    const {data, error} = await programmeTable()
      .select(programmeMetadata + ',code').eq('id', row.id).maybeSingle();
    if (session !== programmeSession) return;
    if (error) throw error;
    if (!data) {
      await refreshAfterChange(session, 'Ce programme a été supprimé.');
      return;
    }
    if (version !== editorVersion || source !== code.value) {
      programmeStatus.textContent = 'L’éditeur a changé pendant le chargement. Clique à nouveau pour ouvrir le programme.';
      return;
    }
    setProgram(data.code, data.name);
    linkProgramme(data);
    programmePanel.close();
    setProgrammeStatus('Programme ouvert.');
    code.focus();
  });
}

function deleteProgramme(row) {
  if (!confirm('Supprimer le programme « ' + row.name + ' » de ton espace ?')) return;
  programmeTask(async session => {
    const {data, error} = await programmeTable().delete().eq('id', row.id)
      .eq('revision', row.revision).select('id').maybeSingle();
    if (session !== programmeSession) return;
    if (error) throw error;
    if (linkedProgramme?.id === row.id) detachProgramme();
    await refreshAfterChange(session, data ? 'Programme supprimé.' : 'Le programme avait déjà changé ou été supprimé.');
  });
}

const themePicker = $('theme');
const themeKey = 'atelier-python-theme';
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themePicker.value = theme;
}
try {
  const savedTheme = localStorage.getItem(themeKey);
  if (['light', 'dark', 'slate'].includes(savedTheme)) applyTheme(savedTheme);
} catch {
  // The theme selector also works without browser storage.
}
themePicker.onchange = () => {
  applyTheme(themePicker.value);
  try { localStorage.setItem(themeKey, themePicker.value); } catch {}
};
