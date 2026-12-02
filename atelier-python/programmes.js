const programmePanel = $('programmes');
const programmeForm = $('programme-form');
const programmeName = $('programme-name');
const programmeStatus = $('programme-status');
const programmeList = $('programme-list');
const updateProgramme = $('update-programme');
const programmeMetadata = 'id,name,revision,updated_at';
let linkedProgramme;
let editorVersion = 0;
let programmeSession = 0;
let programmeBusy = false;

function programmeTable() {
  return authClient.from('atelier_python_programmes');
}

function programmeControls() {
  programmeForm.querySelector('button[type="submit"]').disabled = programmeBusy;
  updateProgramme.disabled = programmeBusy || !linkedProgramme;
  programmeList.querySelectorAll('button').forEach(button => { button.disabled = programmeBusy; });
}

function detachProgramme() {
  editorVersion++;
  linkedProgramme = undefined;
  programmeName.value = '';
  programmeControls();
}

function resetProgrammes() {
  programmeSession++;
  programmeBusy = false;
  programmePanel.open = false;
  programmeList.replaceChildren();
  programmeStatus.textContent = '';
}

function linkProgramme(row) {
  linkedProgramme = row;
  programmeName.value = row.name;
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
    item.append(open, remove);
    programmeList.append(item);
  }
}

async function programmeTask(operation) {
  if (programmeBusy || !activeUserId) return;
  const session = programmeSession;
  programmeBusy = true;
  programmeControls();
  programmeStatus.textContent = 'Chargement…';
  try {
    await operation(session);
  } catch (error) {
    if (session === programmeSession) {
      programmeStatus.textContent = error.code === '23505'
        ? 'Ce nom est déjà utilisé. Choisis un autre nom ou ouvre le programme pour le mettre à jour.'
        : 'Impossible de terminer l’opération. Vérifie ta connexion puis réessaie.';
    }
  } finally {
    if (session === programmeSession) {
      programmeBusy = false;
      programmeControls();
    }
  }
}

programmePanel.addEventListener('toggle', () => {
  if (!programmePanel.open) return;
  programmeTask(async session => {
    await listProgrammes(session);
    if (session === programmeSession) programmeStatus.textContent = '';
  });
});

programmeForm.addEventListener('submit', event => {
  event.preventDefault();
  const rawName = programmeName.value.trim();
  if (!rawName) return;
  const name = /\.py$/i.test(rawName) ? rawName : rawName + '.py';
  if (name.length > 100 || code.value.length > 250000) {
    programmeStatus.textContent = 'Le nom doit tenir sur 100 caractères et le code sur 250 000 caractères.';
    return;
  }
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
});

updateProgramme.addEventListener('click', () => {
  const row = linkedProgramme;
  if (!row) return;
  if (code.value.length > 250000) {
    programmeStatus.textContent = 'Le code dépasse 250 000 caractères.';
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
});

async function refreshAfterChange(session, message) {
  try {
    await listProgrammes(session);
  } catch {
    message += ' La liste n’a pas pu être actualisée.';
  }
  if (session === programmeSession) programmeStatus.textContent = message;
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
    programmeStatus.textContent = 'Programme ouvert.';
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
