# Sécurité de l’application Electron

**Statut** — Exigences de la cible. Chaque protection doit être vérifiée sur l’application installée.

## Fenêtre et IPC

- Créer la fenêtre avec `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` et les protections Chromium actives. Exposer uniquement `window.blindUp` depuis le preload, méthode par méthode. Les callbacks reçoivent des données, sans objet événement Electron ni accès brut à `ipcRenderer`. Limiter le chargement à l’origine et aux pages attendues. Refuser les fenêtres supplémentaires, les navigations distantes et les demandes de permissions dont l’application n’a pas besoin.
- Dans le main, vérifier la fenêtre, la frame principale, l’origine de l’émetteur et la forme des arguments pour chaque opération. Vérifier également l’accès aux ressources demandées et ramener les erreurs à un message métier sans trace interne. Un appel refusé ne doit ni modifier SQLite ni toucher un fichier.
- Définir une CSP à partir de `default-src 'none'` et autoriser explicitement les scripts embarqués, les styles, les images, les médias et le chargement local utilisé par WaveSurfer. Éviter les scripts en ligne et les exceptions globales. Ajuster les règles de style ou de worker au besoin attesté par les essais. Laisser `bypassCSP` et les service workers désactivés pour le protocole local. [Recommandations Electron](https://www.electronjs.org/docs/latest/tutorial/security) · [Privilèges de protocole](https://www.electronjs.org/docs/latest/api/structures/custom-scheme)

## Fichiers et imports

- La racine musicale et les fichiers individuels sont sélectionnés par les dialogues natifs. Le renderer utilise des identifiants. Le main conserve les chemins réels et vérifie que les entrées résolues restent dans la racine autorisée, y compris au moment d’une écriture. Tester les liens symboliques, jonctions Windows, différences de casse et chemins UNC. Pour les actifs du logiciel, limiter le protocole aux répertoires embarqués et aux médias persistés par l’application.
- Valider les fichiers JSON dans le main à l’aide du contrat embarqué, sans résolution réseau. Tester les limites de lecture et les objets non conformes, afficher un diagnostic et conserver l’état d’origine après un rejet. Normaliser uniquement les formes historiques prévues. Un chemin ou une URL importée ne donne aucune autorisation de lecture. Les textes importés s’affichent comme du texte. Les images absentes ou distantes utilisent le fond local de secours.
- Le logiciel ne transmet aucune donnée et n’intègre ni télémétrie ni mise à jour automatique pour la première version. Les journaux sont locaux et évitent les chemins personnels et les bibliothèques complètes. La CI analyse les dépendances verrouillées. Mettre à jour régulièrement Electron et les bibliothèques distribuées, puis rejouer les essais sur les installateurs. [Cycle des versions Electron](https://www.electronjs.org/docs/latest/tutorial/electron-timelines)
