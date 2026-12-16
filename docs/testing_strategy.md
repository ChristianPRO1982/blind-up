# Stratégie de test et critères d’acceptation

**Statut** — Les tests Python et l’application actuelle forment la référence. Le [guide du paquet Python](paquet-linux.md#valider-une-version-avant-publication) consigne les résultats historiques. Cette étude ne reconduit pas leur résultat comme preuve pour Electron.

## Qualification des installateurs

Rejouer les étapes suivantes sur Ubuntu 24.04 et 26.04 x64 pour la première livraison. Suivre ensuite la [matrice](packaging.md) pour qualifier Windows et macOS sur leurs architectures natives. Utiliser un bureau propre avec les protections par défaut et le niveau de privilèges prévu pour l’installation.

1. Télécharger l’artefact et vérifier son SHA-256. Couper le réseau avant l’installation.
2. Installer par le parcours normal du système, sans autre téléchargement. Ouvrir depuis le menu Windows ou Ubuntu, ou depuis Applications sur macOS. Vérifier l’icône, le titre et la présence d’une seule instance de l’application.
3. Choisir un dossier via le dialogue natif, enregistrer la donnée témoin et relancer. Vérifier que le dossier et la donnée persistent, qu’aucun navigateur externe ne s’ouvre et que le logiciel ne crée pas de port TCP en écoute. À la qualification finale, remplacer la donnée témoin par un blind test et lancer une partie avec plusieurs formats audio.
4. Installer la version suivante hors ligne, vérifier la persistance, puis réinstaller cette version. Désinstaller par le mécanisme prévu par le système et vérifier la suppression des binaires et des raccourcis concernés. La suppression des données utilisateur reste une action distincte. Réinstaller et vérifier que les données conservées restent lisibles.
5. Pour chaque essai, relever le système et sa version, l’architecture, le commit, le nom et le hash du paquet, le résultat de chaque étape et les éventuels messages du système. Un échec bloquant empêche de valider le jalon de la cible testée.

## Couverture fonctionnelle

| Niveau | Scénarios et preuve attendue |
| --- | --- |
| Unités avec `node:test` | Règles des deux modes, ordre des manches, progression fixe et continue, indices, minuteries, calcul des extraits, normalisation des tags et entrées JSON. Utiliser des horloges et ordres contrôlés. |
| Services et base | Scan léger et mise à jour, doublons, annulation et relance, répertoires déplacés ou inaccessibles, liens perdus, compteurs, transactions, sauvegarde et restauration. Tester une migration Electron depuis la version précédente et un échec injecté. Vérifier que la sauvegarde et les médias restent récupérables. |
| IPC et protocole | Vérifier les réponses valides et les rejets pour émetteur inattendu, identifiant inconnu, chemin hors racine et JSON invalide. Vérifier lectures complètes et partielles, type MIME, plage hors limites, fichier supprimé et navigation distante refusée. |
| Audio | Utiliser un corpus synthétique ou libre couvrant MP3, FLAC, M4A, AAC et MP4. Comparer les tags, la présence et le contenu des pochettes, les durées, le rendu des formes d’onde et les limites des extraits avec la référence. Confirmer le décodage, le déplacement temporel, la lecture inversée, la progression et les erreurs sur tous les bureaux. Pour les tags MP3/FLAC, prouver l’identité du flux audio encodé et la préservation des métadonnées non éditées, après édition, redémarrage et rescan. Rejouer une interruption, un verrouillage et un manque d’espace. |
| Échanges | Exporter en v1 validé par le [schéma](blindup_contrat.json), réimporter des exports Python, importer une sélection dans un blind test existant et tester la forme historique sans enveloppe. Comparer ordre, réglages, extraits, données source et surcharges. Vérifier un identifiant en collision, un chemin d’un autre système, un morceau absent et une réassociation manuelle. Vérifier l’en-tête et l’ordre des colonnes TSV. |
| Parcours Playwright | Depuis l’accueil, scanner, éditer les tags, créer un blind test, régler un extrait, jouer chaque mode et retourner à l’éditeur avec son brouillon. Vérifier les états chargement, erreur, vide, raccourcis et navigation. Doubler les parcours avec les vrais dialogues sur des bureaux cibles. |

L’intégration Electron de Playwright est expérimentale. Utiliser les simulations de dialogues pour les tests automatisés et rejouer le scénario natif sur un paquet réel. [Playwright Electron](https://playwright.dev/docs/api/class-electron)

## Référence visuelle

Avant de porter les écrans, capturer la version Python au commit de l’[audit](migration_electron.md), après chargement des polices et des médias. Prendre l’accueil, le scan, les tags, l’éditeur avec sa forme d’onde et les panneaux du lecteur pour les deux modes. Capturer aussi les états vides et d’erreur. Employer le même jeu de données, la même plateforme, les mêmes dimensions et la même échelle pour comparer les rendus. Figer les minuteries et neutraliser les animations uniquement pendant la capture, puis vérifier séparément leur déroulement.

Comparer les captures avec une superposition et des assertions sur les dimensions, positions et libellés importants. Tout écart perceptible de mise en page, d’actif, de couleur ou de comportement doit être expliqué et résolu ou accepté avant publication. Réaliser aussi une vérification manuelle des états interactifs que la capture ne couvre pas.
