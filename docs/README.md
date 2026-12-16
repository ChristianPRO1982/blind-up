# Documentation de BLIND UP

BLIND UP est un jeu musical local animé depuis un seul ordinateur. La version actuelle utilise Python, FastAPI et un navigateur. La cible utilise Electron et Node.js. Le site public présente le logiciel, héberge son tutoriel et donne accès aux téléchargements.

## Préparer la refonte Electron

| Document | Usage |
| --- | --- |
| [Roadmap](roadmap.md) | Reprendre le travail depuis le prochain jalon. |
| [Audit de migration](migration_electron.md) | Comprendre l’existant et savoir quels composants reprendre. |
| [Architecture cible](architecture_overview.md) | Répartir les responsabilités, définir les échanges et le stockage. |
| [Choix techniques](technical_stack.md) | Évaluer SQLite, l’audio et Electron Forge. |
| [Sécurité](security.md) | Encadrer la fenêtre, les échanges IPC, les accès locaux et les imports. |
| [Packaging](packaging.md) et [CI/CD](ci_cd.md) | Construire, qualifier et publier les installateurs. |
| [Stratégie de tests](testing_strategy.md) | Vérifier les parcours, les installateurs et la parité visuelle. |

## Références fonctionnelles

- [Spécification produit](product_spec.md), [règles du jeu](gameplay_rules.md) et [charte graphique](specs/charte.md).
- [Accueil](specs/home_panel.md), [scan](specs/library_scan.md) et [éditeur de tags](specs/audio_tag_editor.md).
- [Éditeur de blind tests](specs/blindtest_editor.md), [extraits et formes d’onde](specs/song_waveform_editor.md) et [lecteur](specs/blindtest_player.md).
- [Échanges JSON et TSV](specs/blindtest_json_exchange.md) et [contrat JSON v1](blindup_contrat.json).

Les passages de ces spécifications qui nomment des routes FastAPI ou des détails de persistance décrivent l’implémentation actuelle. La cible fait référence à ces documents pour le comportement du produit.

## Version Python et site public

- [Architecture Python](architecture_python.md), [schéma SQLite Python](specs/db_schema.md) et [paquet Linux historique](paquet-linux.md).
- [Guide de déploiement du site](deploiement-site.md) et [démarrage du dépôt](../README.md#développer-et-lancer-le-logiciel-en-local).
