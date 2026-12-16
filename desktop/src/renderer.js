const version = document.querySelector('#version');
const folder = document.querySelector('#folder');
const choose = document.querySelector('#choose');
const error = document.querySelector('#error');

async function loadState() {
  try {
    const result = await window.blindUp.readState();
    const versionNumber = result.ok ? result.value.version : result.version;
    version.textContent = versionNumber ? `Prototype ${versionNumber}` : 'Prototype';
    folder.textContent = result.ok && result.value.folder ? result.value.folder : 'Aucun dossier sélectionné.';
    if (!result.ok) error.textContent = result.error;
  } catch {
    folder.textContent = 'Dossier indisponible.';
    error.textContent = 'Impossible de lire les réglages.';
  } finally {
    choose.disabled = false;
  }
}

choose.addEventListener('click', async () => {
  choose.disabled = true;
  try {
    const result = await window.blindUp.chooseFolder();
    if (!result.ok) {
      error.textContent = result.error;
    } else if (!result.value.canceled) {
      folder.textContent = result.value.folder;
      error.textContent = '';
    }
  } catch {
    error.textContent = 'Impossible d’ouvrir la sélection du dossier.';
  } finally {
    choose.disabled = false;
  }
});

loadState();
