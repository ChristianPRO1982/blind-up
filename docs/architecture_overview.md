# Architecture cible de BLIND UP

**État** — La revue de la cible a validé le [périmètre du prototype](packaging.md#périmètre-du-prototype). Le jeu jouable correspond à la [version Python](architecture_python.md). Le [prototype Electron](../desktop/README.md) sert à préparer la qualification des installateurs. Les choix qui dépendent d’essais restent consignés dans la [roadmap](roadmap.md#décisions-à-valider).

## Application de bureau

BLIND UP fonctionne sur l’ordinateur de l’animateur, avec Chromium et Node.js embarqués dans Electron. Toutes les fonctions sont utilisables hors ligne dès l’installation. L’exécution ne dépend d’aucun serveur HTTP, port d’écoute, navigateur externe ou composant PWA. La musique, la base, les pochettes et les profils restent sur la machine. Le [site public](deploiement-site.md) présente BLIND UP, héberge le tutoriel et donne accès aux installateurs.

| Couche | Responsabilités |
| --- | --- |
| Main | Cycle de vie et fenêtre Electron, dialogues natifs, contrôle des accès locaux, réglages, services et repositories. Un worker possède la connexion SQLite et sérialise les écritures. Les opérations longues de scan et de tags sont déléguées hors du thread qui pilote l’interface. |
| Preload | Façade `window.blindUp` exposée via `contextBridge`. Une méthode par opération et des abonnements limités aux événements documentés. |
| Renderer | Écrans HTML/CSS/JavaScript, navigation interne, brouillon d’édition, transitions du jeu, WaveSurfer et Web Audio. Les règles de jeu et l’état de la partie en cours restent côté renderer. |

Les pages statiques reprennent le HTML rendu par les templates Jinja2 et la feuille de style actuelle. Les paramètres de navigation tels que l’identifiant du blind test et le mode de l’éditeur sont lus à l’ouverture d’un écran. Les données de l’écran sont chargées via IPC. Conserver les classes CSS, les ressources et les raccourcis en reprenant chaque écran. La [procédure de comparaison visuelle](testing_strategy.md#référence-visuelle) s’applique aux adaptations.

## Contrats IPC

Les méthodes ci-dessous décrivent les opérations exposées. Les arguments sont des objets simples validés dans le main. Les identifiants sont vérifiés dans le catalogue actif. Une réponse contient `{ ok: true, value }` ou `{ ok: false, error: { code, message } }`. Les annulations des dialogues retournent un résultat explicite `{ canceled: true }`. Les messages d’erreur métier couvrent au minimum la requête invalide, le fichier absent, l’accès refusé, le format non pris en charge, le scan déjà actif et l’échec d’écriture.

| Méthodes | Entrée et résultat |
| --- | --- |
| `library.selectFolder()`, `library.listFolders()`, `library.listSongs({ folderId? })` | Dialogue pour définir la bibliothèque. Retour des dossiers identifiés dans cette racine et des titres avec métadonnées et identifiants de médias. |
| `library.startScan({ mode })`, `library.stopScan({ scanId })`, `library.scanStatus({ scanId })`, `library.onScanProgress(callback)` | Modes `light` et `update`. Un scan actif à la fois. Le statut donne l’état, les compteurs et les blind tests affectés. L’abonnement retourne une fonction de désinscription. Un scan annulé ne poursuit pas la suppression des entrées au-delà de son dernier lot confirmé. |
| `library.updateTags({ edits })`, `library.exportTsv()` | Édition par identifiant de morceau et résultat par fichier. Le TSV reprend le contrat existant dans la bibliothèque sélectionnée. |
| `blindtests.list()`, `blindtests.get({ id })`, `blindtests.save({ draft })`, `blindtests.remove({ id })` | Lire, créer, modifier et supprimer. Le retour de sauvegarde fournit le blind test et ses entrées ordonnées. Les entrées indisponibles gardent leurs métadonnées. |
| `blindtests.openImport({ mode })`, `blindtests.exportJson({ draft })` | Fichiers sélectionnés dans des dialogues natifs. Depuis l’accueil, le renderer sauvegarde le brouillon importé comme nouveau blind test. Depuis l’éditeur, il ajoute les morceaux au brouillon courant. L’export accepte un brouillon avant sa sauvegarde SQLite. |
| `media.pickBackground()`, `media.listBackgrounds()` | Import local autorisé par le dialogue et accès à la galerie embarquée. Retour de références de médias, avec un nom d’affichage. |

Les dialogues et les contrôles du système de fichiers sont décrits dans [la politique de sécurité](security.md). Les noms et les types détaillés des données métier reprennent les [spécifications par écran](README.md#références-fonctionnelles) et sont à figer au moment du portage de chaque service. [IPC Electron](https://www.electronjs.org/docs/latest/tutorial/ipc) · [Isolation des contextes](https://www.electronjs.org/docs/latest/tutorial/context-isolation)

## Chargement des médias

Enregistrer le schéma interne `app://blindup` avant la disponibilité d’Electron et installer son gestionnaire sur la session de la fenêtre. Servir uniquement les ressources embarquées et les médias autorisés, avec des routes telles que `/audio/<songId>` et `/media/<mediaId>`. Le main résout le chemin, vérifie sa racine et produit une réponse locale avec le bon type MIME et une taille connue. Un audio accessible prend en charge les requêtes complètes et les plages d’octets. Répondre avec une plage partielle valide pour la lecture et le déplacement temporel, et signaler les plages hors limites. Les fichiers manquants retournent une erreur affichable dans le lecteur.

L’élément audio consomme ce flux pour la lecture normale. WaveSurfer et Web Audio chargent ce même média lorsque l’analyse de la forme d’onde ou le décodage de l’extrait inversé le demandent. La mémoire et le temps de préparation des longs titres font partie des essais. [Protocoles Electron](https://www.electronjs.org/docs/latest/api/protocol)

## Stockage et échanges

- Créer une base neuve et un dossier de données propres à Electron avec un nom d’application stable. Utiliser `app.getPath('userData')` et un sous-dossier dédié pour la base, les réglages, les pochettes, les arrière-plans et les journaux locaux. Le chemin dérive d’AppData sous Windows, d’Application Support sous macOS et de la configuration XDG sous Linux. Les fichiers musicaux restent dans la bibliothèque choisie. [Chemins Electron](https://www.electronjs.org/docs/latest/api/app#appgetpathname)
- Reprendre les relations utiles du [schéma historique](specs/db_schema.md), notamment les morceaux, les blind tests, les entrées ordonnées, leur état et les instantanés de métadonnées. Conserver une version de schéma, créer la base au premier lancement et appliquer les migrations Electron sur une transaction, clés étrangères activées. Sauvegarder la base via l’API de sauvegarde SQLite avant une migration et inclure les médias et réglages nécessaires à la restauration. En cas d’échec, conserver la sauvegarde, annuler la migration et indiquer comment réessayer ou restaurer. La reprise des bases Python est hors périmètre.
- Le [JSON v1](blindup_contrat.json) reste le format d’échange. Conserver réglages, ordre, extraits, surcharges et instantanés. Réutiliser un SHA-256 connu pour retrouver un fichier déplacé quand le contexte fournit ce hash. Le contrat v1 ne contient pas de hash. Un chemin historique peut servir d’indice dans la bibliothèque autorisée si la correspondance est vérifiable. En cas de doute, garder l’entrée manquante et proposer de la réassocier dans l’éditeur. Un identifiant SQLite importé ne suffit jamais à établir une correspondance. Les chemins et identifiants internes restent facultatifs à l’export.
- Remapper les références historiques `/static/` et `/media/` vers les ressources embarquées connues ou les médias locaux disponibles. Pour une image absente ou distante, utiliser le fond de secours et permettre une sélection manuelle. L’original du JSON reste intact.
