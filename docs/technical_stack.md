# Choix techniques et essais de qualification

**Statut** — L’architecture Electron + Node.js est retenue. SQLite, FFmpeg et Forge font l’objet des essais définis ici avant décision finale.

## Socle

Utiliser JavaScript, HTML et CSS avec npm et un lockfile versionné. À la création du prototype, sélectionner le dernier correctif stable de la branche Electron retenue et figer ses versions Electron, Chromium et Node.js dans le rapport. Electron 45.7.0, qui embarque Node.js 24.23.0, est le repère vérifié le 16 décembre 2026. Utiliser Node.js 24 LTS en CI pour la construction et les tests. La documentation actuelle de Forge demande Node.js 22.17 ou supérieur sur la machine de construction. Prendre `node:test` pour les unités et Playwright pour les parcours Electron en gardant les essais bureau pour l’installation et les dialogues natifs. [Versions Electron](https://releases.electronjs.org/?channel=stable) · [Prérequis de Forge](https://github.com/electron/forge#system-requirements) · [Playwright Electron](https://playwright.dev/docs/api/class-electron)

## SQLite

| Option | Intérêt | Validation |
| --- | --- | --- |
| `node:sqlite` | Premier choix. SQLite intégré au Node.js embarqué, sans module natif tiers. `DatabaseSync` est synchrone et sa documentation Node 24 indique un statut de candidat à la publication. | Tester dans un worker de l’application installée. Créer une base, écrire et annuler une transaction, vérifier clés étrangères, sauvegarde et restauration, puis rouvrir après mise à jour sur Ubuntu, puis sur Windows et macOS quand leur portage démarre. Vérifier la réactivité de la fenêtre pendant le scan. |
| `better-sqlite3` | Repli si le module intégré échoue à un critère obligatoire. API synchrone et module natif tiers. | Vérifier les binaires disponibles pour l’ABI Electron retenue ou les construire en CI sur chaque architecture. Rejouer les essais sur les installateurs. |

Les repositories isolent l’accès au moteur. Les instructions utilisent des paramètres liés, des clés étrangères activées et des transactions pour les écritures liées. Tester les valeurs de taille et de date de scan sans perdre la précision des entiers 64 bits. [Documentation Node.js 24](https://github.com/nodejs/node/blob/v24.x/doc/api/sqlite.md) · [Modules natifs Electron](https://www.electronjs.org/docs/latest/tutorial/using-native-node-modules) · [better-sqlite3](https://github.com/WiseLibs/better-sqlite3)

## Audio et métadonnées

| Usage | Version Python | Candidat Electron et qualification |
| --- | --- | --- |
| Scan, durée, tags et pochettes | FFprobe pour les métadonnées, FFmpeg pour les pochettes attachées. | Tester `music-metadata` dans le worker, sur MP3 CBR/VBR, FLAC et fichiers AAC bruts, M4A et MP4 avec piste audio. Comparer durée, tags normalisés et artwork avec la référence. Vérifier également les fichiers sans tag, sans pochette et malformés. |
| Lecture, extraits et forme d’onde | Élément audio, WaveSurfer et Web Audio dans le navigateur. | Reprendre ces composants. Tester le décodage et la lecture réelle dans l’Electron distribué, dont AAC/MP4, les plages d’octets, le déplacement temporel, l’inversion et les deux progressions de la manche 3. |
| Écriture de tags | Mutagen pour titre, artiste, album, année et genre dans MP3 et FLAC. | Essayer TagLib-Wasm en priorité. Tester MP3 ID3v2.2, v2.3 et v2.4, tags personnalisés et pochettes multiples, puis FLAC avec commentaires Vorbis et blocs d’image. Tester l’ajout, la modification et l’effacement d’une valeur. Comparer les flux audio encodés et les métadonnées hors modification avant et après. |

La documentation de `music-metadata` indique Node.js 22 ou supérieur. Pour l’écriture, certaines versions documentent des restrictions sur les anciens tags ID3, dont une conversion pouvant supprimer des champs. Retenir une API d’écriture de cette famille uniquement si sa version exacte réussit les mêmes essais de préservation. TagLib-Wasm documente Node.js 24.23.0 comme minimum pour son backend WASI et un repli Emscripten selon l’environnement. Vérifier le backend réellement chargé dans le paquet, sans demander d’option de lancement à l’utilisateur. Les autres formats conservent le périmètre actuel de lecture et scan. Un échec de décodage doit être signalé avec le nom du morceau et laisser la partie jouable. [music-metadata](https://github.com/Borewit/music-metadata) · [Compatibilité TagLib-Wasm](https://charleswiltgen.github.io/TagLib-Wasm/concepts/runtime-compatibility) · [Codecs Chromium](https://www.chromium.org/audio-video/)

Effectuer les écritures de tags sur une copie de travail créée dans le même dossier que le fichier. Relire et vérifier la copie avant le remplacement. Protéger l’original en cas d’erreur et conserver les permissions. Sérialiser, pour un même morceau, l’édition et le scan impliquant des écritures. En cas d’arrêt entre le remplacement et l’actualisation SQLite, la réconciliation doit rattacher le fichier corrigé à son identifiant précédent. Une coupure, un fichier verrouillé ou un disque plein doit déboucher sur un résultat explicite pour le fichier concerné.

Retirer les exécutables FFmpeg et FFprobe seulement pour les usages couverts par les essais sur tous les paquets. En cas d’écart, conserver le binaire nécessaire, intégré à l’installateur avec ses notices et les éléments requis par la distribution. Si aucun candidat d’écriture ne préserve les fichiers MP3 et FLAC, bloquer la qualification de l’éditeur de tags et éprouver une autre bibliothèque. FFmpeg ne constitue pas un repli automatique pour modifier des tags. [Informations de distribution FFmpeg](https://ffmpeg.org/legal.html)

## Packaging

Évaluer Forge avec ses makers Squirrel.Windows, DEB et DMG. Reproduire les installations, désinstallations et mises à jour hors ligne sur les cibles convenues. Tester WiX MSI si l’EXE échoue pour une contrainte propre à Squirrel. Si les makers Forge ne satisfont pas les critères, relever l’écart exact et comparer un outillage alternatif sur la même grille, puis faire valider le changement avant la livraison de la plateforme concernée. [Makers Forge](https://www.electronforge.io/config/makers) · [WiX MSI](https://www.electronforge.io/config/makers/wix-msi)
